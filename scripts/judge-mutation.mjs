#!/usr/bin/env node
/**
 * 判据承重自检：对每个机制做**定点**变异，要求对应判据变红。
 * 判定标准：目标判据名必须出现在失败行里；只有"任意红"不算通过。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const repo = process.cwd()
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-jm-'))

const MUTATIONS = [
  {
    id: 'M1-redact',
    file: 'core/mindcore/memory.js',
    find: '  return maskDigitRuns(s)',
    repl: '  return s',
    judge: 'F-01',
  },
  {
    id: 'M2-deadline-body',
    file: 'core/mindcore/provider.js',
    find: "json = await withDeadline(res.json(), 'body')",
    repl: 'json = await res.json()',
    judge: 'F-02b',
  },
  {
    id: 'M3-probe-always-true',
    file: 'core/mindcore/runtime.js',
    find: 'function constraintRejects(db, sql, params, expectPattern) {',
    repl: 'function constraintRejects(db, sql, params, expectPattern) {\n  return true',
    judge: 'D3',
  },
  {
    id: 'M4-egress-block',
    file: 'core/mindcore/memory.js',
    find: "confirm: 'block', deny: 'block'",
    repl: "confirm: 'raw', deny: 'block'",
    judge: 'D2',
  },
]

const copy = (src, dst) => fs.cpSync(src, dst, { recursive: true })
const results = []

for (const m of MUTATIONS) {
  const work = path.join(TMP, m.id)
  copy(repo, work)
  fs.rmSync(path.join(work, '.git'), { recursive: true, force: true })
  const target = path.join(work, m.file)
  const before = fs.readFileSync(target, 'utf8')
  const hits = before.split(m.find).length - 1
  if (hits !== 1) {
    results.push({ id: m.id, injected: false, detail: `anchor hits=${hits}（要求恰好 1）`, ok: false })
    continue
  }
  fs.writeFileSync(target, before.replace(m.find, m.repl), 'utf8')

  const r = spawnSync(process.execPath, [path.join(work, 'test', 'mindcore', 's12-v1-review-regressions.test.mjs')], {
    encoding: 'utf8', cwd: work, timeout: 180000,
  })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  const failLines = out.split('\n').filter((l) => l.trim().startsWith('❌')).map((l) => l.trim())
  const caught = failLines.some((l) => l.includes(m.judge))
  results.push({ id: m.id, injected: true, judge: m.judge, exit: r.status, caughtBy: failLines.map((l) => l.slice(0, 60)), ok: caught })
  fs.rmSync(work, { recursive: true, force: true })
}

// 对照：未变异时必须全绿（否则"变红"无意义）
{
  const r = spawnSync(process.execPath, [path.join(repo, 'test', 'mindcore', 's12-v1-review-regressions.test.mjs')], { encoding: 'utf8' })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  const total = (out.match(/合计\s*(\d+)：PASS (\d+) \/ FAIL (\d+)/) || []).slice(1)
  results.push({ id: 'baseline', exit: r.status, total, ok: r.status === 0 })
}

console.log(JSON.stringify(results, null, 1))
const bad = results.filter((r) => !r.ok)
console.log(bad.length ? `\n未通过 ${bad.length} 项：${bad.map((b) => b.id).join(',')}` : '\n全部变异都被对应判据捕获')
fs.rmSync(TMP, { recursive: true, force: true })
process.exit(bad.length ? 1 : 0)
