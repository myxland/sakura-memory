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
    judge: 'F-01b',
  },
  {
    id: 'M2-deadline-body',
    file: 'core/mindcore/provider.js',
    find: "json = await withDeadline(res.json(), 'body')",
    repl: 'json = await res.json()',
    judge: 'F-02b',
  },
  {
    id: 'M3-check-detection',
    file: 'core/mindcore/runtime.js',
    find: "    if (!hasStatusEnum) missingConstraints.push('operation_keys.status CHECK')",
    repl: '    /* mutation: status CHECK detection removed */',
    judge: 'D3',
  },
  {
    id: 'M4-egress-block',
    file: 'core/mindcore/memory.js',
    find: "confirm: 'block', deny: 'block'",
    repl: "confirm: 'raw', deny: 'block'",
    judge: 'D2',
  },
  {
    id: 'M5-abort-on-timeout',
    file: 'core/mindcore/provider.js',
    find: '          try { controller?.abort() } catch { /* ignore */ }',
    repl: '          /* mutation: abort removed */',
    judge: 'D9',
  },
  {
    id: 'M6-migration-message',
    file: 'core/mindcore/runtime.js',
    find: 'throw new Error(`迁移后结构不完整：${describeShape(shape)}`)',
    repl: 'throw new Error(`迁移后结构不完整`)',
    judge: 'D4',
  },
  // M7（删除内层 db.close）已移除：prepareDatabase 现在有"任何失败都关闭连接"的外层兜底，
  // 删掉内层 close 不改变可观测行为，属等价变异，不能计作检出。
  {
    id: 'M8-ssn-separator',
    file: 'core/mindcore/memory.js',
    find: 'const isSsn = hasSep && /^[0-9]{9}$/.test(d)',
    repl: 'const isSsn = /^[0-9]{9}$/.test(d)',
    judge: 'D6',
  },
  {
    id: 'M9-email-local-part',
    file: 'core/mindcore/memory.js',
    find: '[^\\s@＠]{1,64}\\s*[@＠]',
    repl: '[A-Za-z0-9._%+-]{1,64}\\s*[@＠]',
    judge: 'F-01b',
  },
  // M10（busy_timeout 复位）已移除：复位是**双保险**（applySchema 内 + prepareDatabase 末尾），
  // 单行变异必然等价。实测同时删除两处 → B-1/B-2 双红（见提交说明），故改由双行变异证明。
  {
    id: 'M11-recall-exclude',
    file: 'core/mindcore/cli.js',
    find: "limit: Number(env.MINDCORE_LIMIT ?? 5), excludeBlocked: true",
    repl: 'limit: Number(env.MINDCORE_LIMIT ?? 5)',
    judge: 'N-1',
  },
  {
    // 让剥离器忽略"是否在字符串里"：字面量里的 -- 会被当注释吞掉
    id: 'M13-strip-comments',
    file: 'core/mindcore/runtime.js',
    find: '    if (inStr) {',
    repl: '    if (false) {',
    judge: 'N-2b',
  },
  {
    // 完全关闭注释剥离：把 CHECK 写进注释即可骗过判定
    id: 'M14-no-comment-strip',
    file: 'core/mindcore/runtime.js',
    find: '    const uncommented = stripSqlComments(ddl)',
    repl: '    const uncommented = ddl',
    judge: 'N-2',
  },
  {
    id: 'M15-domain-list',
    file: 'scripts/system-test.mjs',
    find: 'const DOMAIN = /E_DB_BUSY|E_LOCK_HELD|E_TX_BUSY_BUDGET/',
    repl: 'const DOMAIN = /E_SCHEMA_BUSY|E_MIGRATION_BUSY/',
    judge: 'D-4',
  },
  {
    id: 'M16-reply-line',
    file: 'scripts/system-test.mjs',
    find: "const replyOf = (out) => (out.split('\\n').find((l) => l.startsWith('reply:')) ?? out.split('\\n')[0] ?? '').trim().slice(0, 60)",
    repl: "const replyOf = (out) => (out.split('\\n')[0] ?? '')",
    judge: 'D-5',
  },
  // M17（截断判据）已移除：它变异的是**判据工具自身**，而被运行的进程已加载源码，观察不到变化。
  // D-3 的承重由 s12 的守卫判据（读源文件断言 null 计入截断）保证。
]

const copy = (src, dst) => {
  // 只复制判据运行所需的部分：整树复制会把 docs/ 与历史产物也搬一遍，慢且无意义
  fs.mkdirSync(dst, { recursive: true })
  for (const entry of ['core', 'test', 'scripts', 'package.json']) {
    const from = path.join(src, entry)
    if (!fs.existsSync(from)) continue
    fs.cpSync(from, path.join(dst, entry), { recursive: true })
  }
}
const results = []

for (const m of MUTATIONS) {
  console.error(`[start] ${m.id}`)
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
    encoding: 'utf8', cwd: work, timeout: 60000,
  })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  const timedOut = r.error && String(r.error.code) === 'ETIMEDOUT'
  const failLines = out.split('\n').filter((l) => l.trim().startsWith('❌')).map((l) => l.trim())
  // 必须**精确**命中该判据名：'❌ F-01b' 不算 'F-01' 的捕获（防止前缀撞名造成假阳性）
  const exact = new RegExp(`^❌\\s*${m.judge.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}(\\s|$)`)
  const caught = failLines.some((l) => exact.test(l))
  const effectiveOk = m.expect === 'unreachable' ? !caught : caught
  // N-6：解析本次真实执行了多少条判据；少于基线总数说明尾部没跑到（截断），必须显式告警
  const printed = (out.match(/合计\s*(\d+)：PASS \d+ \/ FAIL \d+/) || [])[1]
  const printedCount = printed ? Number(printed) : null
  results.push({ id: m.id, injected: true, judge: m.judge, exit: r.status, timedOut: Boolean(timedOut), caughtBy: failLines.map((l) => l.slice(0, 60)), ok: effectiveOk, expectedUnreachable: m.expect === 'unreachable', printedCount })
  console.error(`[done] ${m.id} ok=${effectiveOk} exit=${r.status} printed=${printedCount}${timedOut ? ' (截断：套件未自行退出，按已产出红行判定)' : ''}`)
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
// N-6：基准总数来自未变异基线；任何变异的 printedCount 小于它，说明尾部判据没跑到
const baseline = results.find((r) => r.id === 'baseline')
const expectedCount = baseline?.total ? Number(baseline.total[0]) : null
// D-3：截断或崩溃的运行打不出"合计 N"行 → printedCount 为 null。
// null 本身**就是**截断信号（无论是否命中 60s 超时），必须计入，否则告警是死代码。
const truncated = expectedCount
  ? results.filter((x) => x.injected && (x.printedCount === null || x.printedCount < expectedCount))
  : []
if (truncated.length) {
  console.warn(`\n⚠️ 尾部判据未执行（${truncated.length} 个变异）：`
    + truncated.map((x) => `${x.id}(${x.printedCount}/${expectedCount})`).join(', ')
    + ' —— 这些变异里若还有其它真实失败，本工具看不到')
}
console.log(bad.length ? `\n未通过 ${bad.length} 项：${bad.map((b) => b.id).join(',')}` : '\n全部变异都被对应判据捕获')
fs.rmSync(TMP, { recursive: true, force: true })
process.exit(bad.length || truncated.length ? 1 : 0)
