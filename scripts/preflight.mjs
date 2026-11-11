#!/usr/bin/env node
/**
 * 报告前自检闸门（`scripts/preflight.mjs`）
 *
 * 起因：P0 四项修复中，每一项都在"我改的那一处"正确、但破坏别处（E-22 签名改后未查调用点）。
 * 本脚本在**向人类汇报之前**强制执行，任一项红即不得汇报。
 *
 * 检查：
 *  P1 全部自测必须以退出码 0 结束（并回显各自汇总行）
 *  P2 G5 对入口件 v11 必须绿
 *  P3 生成器产物不得含 [object Object] / undefined / NaN
 *  P4 最近一次提交改动的脚本，若改了 `export function`/返回结构，必须能在自测中被调用到
 *  P5 证据包关键字段必须是合法枚举值（git_status / core_diff / C4_judges_status）
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const res = []
const run = (argv) => {
  try { return { code: 0, out: execFileSync('node', argv, { cwd: ROOT, encoding: 'utf8' }) } }
  catch (e) { return { code: e.status ?? 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
}

// P1 自测
const TESTS = [
  ['scripts/audit-screen-selftest.mjs', 'B-1 回归'],
  ['scripts/freeze-evidence-selftest.mjs', 'A-5 命令三态'],
  ['scripts/freeze-evidence-selftest-c4.mjs', 'A-2 C4 探针（含生成器级）'],
  ['scripts/g5-selftest.mjs', 'G5 闸门自测'],
]
const summaries = []
let testsOk = true
for (const [f, name] of TESTS) {
  const r = run([path.join(ROOT, f)])
  if (r.code !== 0) testsOk = false
  const sum = (r.out.split('\n').find((l) => l.includes('合计') || l.includes('结果')) ?? '').trim()
  summaries.push(`${r.code === 0 ? '✅' : '❌'} ${name}（${f}）exit=${r.code} ${sum}`)
}
res.push({ id: 'P1', name: '全部自测 exit=0', ok: testsOk, detail: summaries.join('\n') })

// P2 G5
{
  const r = run([path.join(ROOT, 'scripts/draft-selfcheck.mjs'), path.join(ROOT, 'docs/H-8-7-I-cal-2-规则修订草案-v11.md')])
  res.push({ id: 'P2', name: 'G5 对入口件 v11 全绿', ok: r.code === 0, detail: r.out.split('\n').filter((l) => l.includes('合计')).join(' ') || `exit=${r.code}` })
}

// P3 生成器产物不得含 [object Object] / undefined / NaN
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'))
  const out = path.join(tmp, 'p.md')
  try { execFileSync('node', [path.join(ROOT, 'scripts/freeze-evidence.mjs'), '--out=' + out], { encoding: 'utf8' }) } catch { /* 允许非零 */ }
  const t = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : ''
  const bad = ['[object Object]', 'NaN', 'undefined'].filter((k) => t.includes(k))
  fs.rmSync(tmp, { recursive: true, force: true })
  res.push({ id: 'P3', name: '生成器产物无 [object Object]/undefined/NaN', ok: bad.length === 0, detail: bad.length ? '命中: ' + bad.join(', ') : 'clean' })
}

// P4 改了导出的脚本，必须在自测里被 import（防止"改了没人调用"）
{
  const files = ['scripts/freeze-evidence.mjs', 'scripts/draft-selfcheck.mjs', 'scripts/audit-screen.mjs']
  const missing = []
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8')
    const hasExport = /export function /.test(src)
    if (!hasExport) continue
    const name = path.basename(f, '.mjs')
    const imported = TESTS.some(([t]) => fs.readFileSync(path.join(ROOT, t), 'utf8').includes(name))
    if (!imported) missing.push(`${f} 有 export 但无自测 import 其函数`)
  }
  res.push({ id: 'P4', name: '导出的函数被自测覆盖', ok: missing.length === 0, detail: missing.join('; ') || '全部被引用' })
}

// P5 证据包关键字段枚举合法
{
  const p = path.join(ROOT, 'docs/冻结证据包-v1.5-2026-11-11.md')
  const t = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''
  const g = (re) => (re.exec(t) ?? [])[1]?.trim() ?? ''
  const git = g(/^git_status: (.+)$/m)
  const core = g(/^core_diff_vs_c661abe: (\w+)/m)
  const c4 = g(/^C4_judges_status: (\w+)/m)
  const okGit = ['clean', 'dirty', 'unknown'].includes(git)
  const okCore = ['empty', 'non_empty', 'unknown'].includes(core)
  const okC4 = ['absent', 'partial', 'files_present_not_run'].includes(c4)
  res.push({ id: 'P5', name: '证据包关键字段枚举合法', ok: okGit && okCore && okC4, detail: `git=${git} core=${core} c4=${c4}` })
}

const fail = res.filter((r) => !r.ok)
console.log('\n报告前自检闸门\n')
for (const r of res) console.log(`${r.ok ? '✅' : '❌'} ${r.id} ${r.name}\n     ${r.detail.replace(/\n/g, '\n     ')}`)
console.log(`\n合计 ${res.length}：PASS ${res.length - fail.length} / FAIL ${fail.length}`)
if (fail.length) { console.log('\n【不得向人类汇报】先修红项。\n'); process.exit(1) }
console.log('\n自检全绿，可以汇报。\n')
