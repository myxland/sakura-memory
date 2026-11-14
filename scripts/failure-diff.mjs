#!/usr/bin/env node
/** 采集统一入口的失败用例标识，并与基线提交 e15ffe8 的失败用例逐条对照。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const repo = process.cwd()
const BASE = process.env.MC_BASE_SHA ?? 'e15ffe8'

/** 解析一个测试文件的输出，取出失败用例标识 */
function failuresOf(out) {
  const ids = []
  for (const line of out.split('\n')) {
    const t = line.trim()
    if (!t.startsWith('✗')) continue
    // 取 ✗ 之后到第一个分隔符前的内容作为用例标识
    const body = t.replace(/^✗\s*/, '')
    const cut = body.split('←')[0].split('｜')[0].split('|')[0]
    ids.push(cut.trim().slice(0, 160))
  }
  return [...new Set(ids)]
}

function runFile(abs) {
  const r = spawnSync(process.execPath, [abs], { encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 })
  return {
    out: `${r.stdout ?? ''}${r.stderr ?? ''}`,
    exit: r.status,
    timedOut: r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM' || r.signal === 'SIGKILL',
  }
}

/** 每个文件的完整观测：退出码、是否超时、解析到的失败标识 */
function snapshotFile(abs) {
  const r = runFile(abs)
  return { ids: failuresOf(r.out), exit: r.exit, timedOut: Boolean(r.timedOut), hasResultLine: /结果：\d+ 通过 \/ \d+ 失败/.test(r.out) }
}

// 1) 当前候选：跑 A 级全部，记录退出码/超时/失败标识
const IND = path.join(repo, 'test', 'independent')
const files = fs.readdirSync(IND).filter((f) => f.endsWith('.test.mjs')).sort()
const now = {}
const nowMeta = {}
for (const f of files) {
  const o = snapshotFile(path.join(IND, f))
  nowMeta[f] = { exit: o.exit, timedOut: o.timedOut, hasResultLine: o.hasResultLine }
  if (o.ids.length) now[f] = o.ids
}

// 2) 基线 e15ffe8：独立 worktree 上跑同一批文件
const wt = path.join(os.tmpdir(), `mc-base-${Date.now().toString(36)}`)
spawnSync('git', ['worktree', 'add', '-q', '--detach', wt, BASE], { cwd: repo, encoding: 'utf8' })
const base = {}
const baseMeta = {}
try {
  const baseInd = path.join(wt, 'test', 'independent')
  const baseFiles = fs.existsSync(baseInd) ? fs.readdirSync(baseInd).filter((f) => f.endsWith('.test.mjs')).sort() : []
  for (const f of baseFiles) {
    const o = snapshotFile(path.join(baseInd, f))
    baseMeta[f] = { exit: o.exit, timedOut: o.timedOut, hasResultLine: o.hasResultLine }
    if (o.ids.length) base[f] = o.ids
  }
} finally {
  spawnSync('git', ['worktree', 'remove', '--force', wt], { cwd: repo, encoding: 'utf8' })
}

// 3) 对照（以"解析到的标识"为准，同时保留退出码/超时等无法解析的观测）
const rows = []
for (const f of Object.keys(now)) {
  const nowIds = now[f]
  const baseIds = base[f] ?? []
  const same = JSON.stringify(nowIds) === JSON.stringify(baseIds)
  rows.push({ file: f, nowCount: nowIds.length, baseCount: baseIds.length, identical: same, nowIds, baseIds, nowMeta: nowMeta[f], baseMeta: baseMeta[f] })
}
// 退出码非 0、或超时、或没有标准结果行的文件，单独列出（这些不能仅凭标识判断）
const unparsed = []
for (const f of files) {
  const m = nowMeta[f]
  if (!m) continue
  if (!m.hasResultLine || m.timedOut || m.exit !== 0) {
    const bm = baseMeta[f] ?? {}
    unparsed.push({ file: f, exit: m.exit, timedOut: m.timedOut, hasResultLine: m.hasResultLine, baseExit: bm.exit ?? null, baseTimedOut: bm.timedOut ?? null })
  }
}
const result = { base: BASE, generatedAt: new Date().toISOString(), rows, unparsed,
  onlyNow: Object.keys(now).filter((f) => !base[f]), onlyBase: Object.keys(base).filter((f) => !now[f]) }
fs.writeFileSync(path.join(os.tmpdir(), 'mc-failure-diff.json'), JSON.stringify(result, null, 1), 'utf8')

console.log(`基线 ${BASE} ｜ 当前候选`)
for (const r of rows) {
  console.log(`${r.file}: now=${r.nowCount} base=${r.baseCount} identical=${r.identical} exit=${r.nowMeta.exit} timedOut=${r.nowMeta.timedOut}`)
  if (!r.identical) {
    for (const id of r.nowIds) if (!r.baseIds.includes(id)) console.log('   仅当前: ' + id.slice(0, 110))
    for (const id of r.baseIds) if (!r.nowIds.includes(id)) console.log('   仅基线: ' + id.slice(0, 110))
  }
}
console.log('仅当前有失败套件:', result.onlyNow.length ? result.onlyNow.join(',') : '无')
console.log('仅基线有失败套件:', result.onlyBase.length ? result.onlyBase.join(',') : '无')
console.log('无法仅凭标识判断的文件（非零退出/超时/无标准结果行）:', result.unparsed.map((u) => `${u.file}(exit=${u.exit},timeout=${u.timedOut})`).join(' | ') || '无')
