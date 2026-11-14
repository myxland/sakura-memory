#!/usr/bin/env node
/**
 * 判据承重自检：对每个机制做**定点**变异，要求对应判据变红。
 * 判定标准：目标判据名必须出现在失败行里；只有"任意红"不算通过。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { computeTruncated, caughtByJudge } from './lib/mutation-lib.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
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
    // 规范化时不再剥注释：规范比对会把注释里的文本当成语句的一部分
    id: 'M13-normalize-keeps-comments',
    file: 'core/mindcore/runtime.js',
    find: "    if (ch === '-' && src[i + 1] === '-') { while (i < src.length && src[i] !== '\\n') i += 1; continue }\n    if (ch === '/' && src[i + 1] === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; continue }\n    if (ch === \"'\") { const end = skipString(i); out += src.slice(i, end); i = end; continue }",
    repl: "    if (false) { /* mutation */ }",
    judge: 'N-2b',
  },
  {
  // M14（关闭结构净化）已移除：结构与行为探针互为兜底，单独关闭一个不会改变结论。
  // 实测同时关闭两者（3 行改动）→ N-2 变红；与 M7/M10/M17 同类，属等价变异，计作检出会误导。
    id: 'M15-domain-list',
    file: 'scripts/lib/system-test-lib.mjs',
    find: "export const DOMAIN_CODES = Object.freeze(['E_DB_BUSY', 'E_LOCK_HELD', 'E_TX_BUSY_BUDGET'])",
    repl: "export const DOMAIN_CODES = Object.freeze(['E_SCHEMA_BUSY', 'E_MIGRATION_BUSY'])",
    judge: 'D-4',
  },
  {
    id: 'M16-reply-line',
    file: 'scripts/lib/system-test-lib.mjs',
    find: "const reply = lines.find((l) => l.startsWith('reply:'))",
    repl: 'const reply = lines[0]',
    judge: 'D-5',
  },
  {
    // 截断判定：把 null 排除在外（= 本次要修的旧行为）
    id: 'M18-truncated-null',
    file: 'scripts/lib/mutation-lib.mjs',
    find: '&& (r.printedCount === null || r.printedCount === undefined || r.printedCount < expectedCount))',
    repl: '&& (r.printedCount !== null && r.printedCount < expectedCount))',
    judge: 'D-3',
  },
  {
    // 退回单哨兵探针：读不到规范 DDL 时，`OR status='anything'` 会被放行
    id: 'M20-single-sentinel',
    file: 'core/mindcore/runtime.js',
    find: "const junkStatuses = ['BOGUS', 'anything', 'zzz-invalid', '', 'PENDING ']",
    repl: "const junkStatuses = ['BOGUS']",
    judge: 'N-1b',
  },
  {
    // 关掉"与规范 DDL 比对"（改成恒真）：伪造/改写的建表语句会被放行
    id: 'M21-no-canonical-compare',
    file: 'core/mindcore/runtime.js',
    find: '      const actual = normalizeDdl(ddl)',
    repl: '      const actual = canonNorm',
    judge: 'N-1/N-2',
  },
  {
    // 升级分支退回手写 DDL（= 上一版造成 v0 升级失败的写法）
    id: 'M23-handwritten-upgrade-ddl',
    file: 'core/mindcore/runtime.js',
    find: '    try { db.exec(canonicalOperationKeys) } catch (e) {',
    repl: "    try { db.exec(`CREATE TABLE IF NOT EXISTS operation_keys (scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL, status TEXT NOT NULL, result_ref TEXT, error_code TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (scope_type, scope_id, operation_id))`) } catch (e) {",
    judge: 'M-1',
  },
  {
    // schemaPath 只在迁移分支生效（= 上一版只修一半的形态）
    id: 'M24-schema-path-half',
    file: 'core/mindcore/runtime.js',
    find: '    if (current === SCHEMA_VERSION) {\n      const shape = validateSchema(db, { schemaPath: resolvedSchema })',
    repl: '    if (current === SCHEMA_VERSION) {\n      const shape = validateSchema(db)',
    judge: 'M-2',
  },
  {
    // 括号配平不跳过注释：表体注释里的 `)` 会截断 DDL，建表失败
    id: 'M25-paren-skips-comments',
    file: 'core/mindcore/runtime.js',
    find: "  const start = m.index\n  while (i < src.length) {\n    const ch = src[i]\n    // N-2：注释里的括号不得参与配平（否则表体注释写个 `)` 就会截断 DDL，进而让迁移建表失败）\n    if (ch === '-' && src[i + 1] === '-') { while (i < src.length && src[i] !== '\\n') i += 1; continue }\n    if (ch === '/' && src[i + 1] === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; continue }",
    repl: "  const start = m.index\n  while (i < src.length) {\n    const ch = src[i]",
    judge: 'M-3',
  },
  {
    // 删掉 already-exists 幂等：自定义 schema 无 IF NOT EXISTS + 表已存在 → 迁移被打死
    id: 'M26-no-already-exists',
    file: 'core/mindcore/runtime.js',
    find: '    try { db.exec(canonicalOperationKeys) } catch (e) {',
    repl: '    try { db.exec(canonicalOperationKeys) } catch (e) { if (true) throw e',
    judge: 'M-2',
  },
  {
    // 删掉预扫描的注释跳过：注释里的假建表语句会被当成规范语句
    id: 'M27-no-prescan',
    file: 'core/mindcore/runtime.js',
    find: "    const rest = src.slice(p, p + 200)\n    const mm = re.exec(rest)",
    repl: "    const rest = ''\n    const mm = null",
    judge: 'M-4',
  },
  {
    // 删掉配平里的引号标识符跳过：标识符里的括号会打乱配平
    id: 'M28-no-quoted-skip',
    file: 'core/mindcore/runtime.js',
    find: "    if (ch === '\"' || ch === '`' || ch === '[') {\n      const close = ch === '[' ? ']' : ch\n      i += 1\n      while (i < src.length && src[i] !== close) i += 1",
    repl: "    if (false) {",
    judge: 'M-5',
  },
  {
    // schemaPath 读不到时退回探针（= 上一版只写在纸面上的 fail-closed）
    id: 'M29-schemapath-silent',
    file: 'core/mindcore/runtime.js',
    find: "      schemaText = options.schemaPath ? '' : null",
    repl: "      schemaText = null",
    judge: 'M-6',
  },
  // M30（重复定义守卫）已移除：该守卫在 fresh 与 upgrade 两条路径上都无法被行为区分（都以错误收场），
  // 因此不再保留无法验证的机制；单一定义契约改由 M-7 的静态判据保证。
  {
    // state_kv 不再逐字比对：多一列也放行
    id: 'M31-no-statekv-compare',
    file: 'core/mindcore/runtime.js',
    find: "      missingConstraints.push('state_kv 建表语句与规范不一致')",
    repl: "      void canonicalKv; void actualKv",
    judge: 'M-8',
  },
  {
    // 重复定义守卫失效：诱饵定义会被当规范语句落库（fail-open）
    id: 'M32-no-dup-guard',
    file: 'core/mindcore/runtime.js',
    find: "    const defRe = new RegExp(`create\\\\s+table\\\\s+(if\\\\s+not\\\\s+exists\\\\s+)?(([\"\\`\\\\[]?main[\"\\`\\\\]]?)\\\\s*\\\\.\\\\s*)?[\"\\`\\\\[]?${table}[\"\\`\\\\]]?\\\\s*\\\\(`, 'i')",
    repl: "    const defRe = /never-matches/",
    judge: 'M-9',
  },
  {
    // state_kv 抽不出规范 DDL 时跳过比对（fail-open）
    id: 'M33-statekv-skip-on-null',
    file: 'core/mindcore/runtime.js',
    find: "    if (!canonicalKv || norm(actualKv) !== norm(canonicalKv)) {",
    repl: "    if (canonicalKv && norm(actualKv) !== norm(canonicalKv)) {",
    judge: 'M-10',
  },
  {
    // 新建库的 audit_logs 丢掉 AUTOINCREMENT（M-11 覆盖）
    id: 'M34-audit-no-autoincrement',
    file: 'core/schema.sql',
    find: "CREATE TABLE IF NOT EXISTS audit_logs (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,",
    repl: "CREATE TABLE IF NOT EXISTS audit_logs (\n  id INTEGER PRIMARY KEY,",
    judge: 'M-11',
  },
  {
    // 丢掉 detail 的 512 长度 CHECK（M-11 覆盖）
    id: 'M35-audit-no-detail-check',
    file: 'core/schema.sql',
    find: 'CHECK (detail IS NULL OR length(detail) <= 512)',
    repl: 'CHECK (detail IS NULL OR 1=1)',
    judge: 'M-11',
  },
  {
    // 守卫不再跳过注释/字符串：定义之后的注释会被当成重复定义
    id: 'M36-guard-no-skip',
    file: 'core/mindcore/runtime.js',
    find: "      if (ch === '-' && src[p + 1] === '-') { while (p < src.length && src[p] !== '\\n') p += 1; continue }\n      if (ch === '/' && src[p + 1] === '*') { p += 2; while (p < src.length && !(src[p] === '*' && src[p + 1] === '/')) p += 1; p += 2; continue }",
    repl: "    if (false) { /* mutation */ }",
    judge: 'M-12',
  },
  {
    // fresh 分支不再做重复定义自检：诱饵形状会被落库
    id: 'M37-fresh-no-dup-check',
    file: 'core/mindcore/runtime.js',
    find: '    assertNoDuplicateDefinitions(fs.readFileSync(resolved, \'utf8\'))',
    repl: "    void assertNoDuplicateDefinitions;",
    judge: 'M-9',
  },
  // M22（忽略探针 missing）已移除：DDL 与规范一致时，探针只作补充，单独关闭它不改变任何判定。
  // 试针独立守住的路径由 N-1b 与 M20 覆盖。
  // M17（截断判据）已移除：它变异的是**判据工具自身**，而被运行的进程已加载源码，观察不到变化。
  // D-3 的承重由 s12 的行为判据（直接调 computeTruncated）保证。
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
  const caught = caughtByJudge(failLines, m.judge)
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

// N-8：异常/中断路径也要清理临时目录（进程退出时兜底）
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }) } catch { /* ignore */ } })

console.log(JSON.stringify(results, null, 1))
const bad = results.filter((r) => !r.ok)
// N-6：基准总数来自未变异基线；任何变异的 printedCount 小于它，说明尾部判据没跑到
const baseline = results.find((r) => r.id === 'baseline')
const expectedCount = baseline?.total ? Number(baseline.total[0]) : null
// D-3：截断或崩溃的运行打不出"合计 N"行 → printedCount 为 null。
// null 本身**就是**截断信号（无论是否命中 60s 超时），必须计入，否则告警是死代码。
const truncated = computeTruncated(results, expectedCount)
if (truncated.length) {
  console.warn(`\n⚠️ 尾部判据未执行（${truncated.length} 个变异）：`
    + truncated.map((x) => `${x.id}(${x.printedCount}/${expectedCount})`).join(', ')
    + ' —— 这些变异里若还有其它真实失败，本工具看不到')
}
console.log(bad.length ? `\n未通过 ${bad.length} 项：${bad.map((b) => b.id).join(',')}` : '\n全部变异都被对应判据捕获')
fs.rmSync(TMP, { recursive: true, force: true })
process.exit(bad.length || truncated.length ? 1 : 0)
