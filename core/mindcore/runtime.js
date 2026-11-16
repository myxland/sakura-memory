/**
 * Mind Core 首版 · 运行时编排（初始化 / 迁移 / 启动 / 关闭）
 *
 * 启动顺序（裁决 §四）：
 *   打开库 → 核对/迁移 schema（失败即阻断）→ 建立或读取持久身份
 *   → 取得独占锁（无法验证存活则保守拒绝接管）→ 恢复 pending → 就绪
 */
import fs from 'node:fs'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { openDatabase, DalError, isUnusable } from './dal.js'
import { ensureIdentity, getIdentity, assertIdentity } from './identity.js'
import { acquire, takeoverIfExpired, heartbeat, release, resumePending, inspectLock, HEARTBEAT_INTERVAL_MS } from './lock.js'
import { beginOperation, completeOperation, recoverPending, runIdempotent, listNeedsReview, inspect } from './idempotency.js'
import * as audit from './audit.js'

export const SCHEMA_VERSION = 1

export class RuntimeError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'RuntimeError'
    this.code = code
    Object.assign(this, extra)
  }
}

/**
 * 平台启动标识。
 * - Linux：读 /proc/sys/kernel/random/boot_id（内核提供，重启必变、同次启动稳定）→ source='kernel-boot-id'
 * - 其他平台：用 uptime 反推启动时刻，**按秒取整**（P2-01：原为 10 分钟桶，重启后可能落回同一桶，
 *   导致无法识别启动周期变化）。秒级桶配合 `verifiable:false`：调用方不得把它当作"确认已换启动周期"的证据。
 * - 读不到 uptime（异常）→ source='unavailable'、verifiable:false，调用方必须保守拒绝接管。
 */
export function bootIdentity(now = Date.now()) {
  try {
    const raw = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
    if (/^[0-9a-f-]{36}$/i.test(raw)) {
      return {
        id: createHash('sha256').update(`kernel:${raw}`).digest('hex').slice(0, 16),
        source: 'kernel-boot-id',
        verifiable: true,
      }
    }
  } catch { /* 非 Linux 或不可读 */ }
  try {
    const up = os.uptime()
    if (Number.isFinite(up) && up >= 0) {
      const bootMs = Math.floor((now - up * 1000) / 1000) * 1000
      return {
        id: createHash('sha256').update(`uptime:${bootMs}`).digest('hex').slice(0, 16),
        source: 'uptime-second',
        verifiable: false,   // 推算值：可作诊断，不可作"已换启动周期"的证明
      }
    }
  } catch { /* fallthrough */ }
  return { id: 'unavailable', source: 'unavailable', verifiable: false }
}

/** 兼容旧调用：只取 id */
export function hostBootId(now = Date.now()) {
  return bootIdentity(now).id
}

/** 真实 PID 存活探测；返回布尔，探测本身失败时抛错（调用方据此保守拒绝） */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return 'unknown'
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    if (e.code === 'ESRCH') return false
    return 'unknown'
  }
}

/** 只读查询的 BUSY 重试：busy_timeout=0 下，别人 COMMIT 期间的 EXCLUSIVE 锁会让读立即失败 */
function readWithRetry(fn, attempts = 10) {
  let last = null
  for (let i = 1; i <= attempts; i += 1) {
    try { return fn() } catch (e) {
      last = e
      if (!/database is locked|SQLITE_BUSY/i.test(String(e && e.message))) throw e
      try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(80, 2 ** (i - 1))) } catch { /* ignore */ }
    }
  }
  // D-3：重试耗尽后给**域码**，不要把裸 ERR_SQLITE_ERROR 抛给调用方
  throw new RuntimeError('E_DB_BUSY', `数据库在重试预算内始终被锁：${String(last && last.message)}`, { cause: last })
}

function readUserVersion(db) {
  return readWithRetry(() => db.prepare('PRAGMA user_version').get().user_version)
}

function setUserVersion(db, v) {
  db.exec(`PRAGMA user_version = ${Number(v)}`)
}

const tableExists = (db, name) => Boolean(readWithRetry(() => db.prepare(
  `SELECT name FROM sqlite_master WHERE type='table' AND name=?`).get(name)))

const columnExists = (db, table, col) => readWithRetry(
  () => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col))

/**
 * 应用 schema。schema.sql 只在**空库**上整份执行；
 * 已有库走"逐项补齐"，因为 SQLite 的 ALTER TABLE ADD COLUMN 不支持 IF NOT EXISTS。
 */
export function applySchema(db, schemaPath = null) {
  // N-7：默认路径改为相对本文件解析，避免依赖 cwd
  const resolved = schemaPath ?? fileURLToPath(new URL('../schema.sql', import.meta.url))
  // N-4：schema.sql 里的 `PRAGMA busy_timeout = 5000` 会在执行时生效（含迁移事务内部），
  // 因此**每次**执行 schema 之后都必须复位为 0，而不是只在 prepareDatabase 末尾复位一次。
  const applyAndReset = () => {
    // try/finally：schema 执行**中途失败**时同样要把 busy_timeout 复位，否则连接留在 5000ms
    try {
      db.exec(fs.readFileSync(resolved, 'utf8'))
    } finally {
      try { db.exec('PRAGMA busy_timeout = 0') } catch { /* ignore */ }
    }
  }
  // 重复定义守卫必须覆盖**所有**必备表与**所有**路径：fresh 分支若直接 exec 整份 schema，
  // 诱饵定义（在前）会先建表、真定义撞 already-exists 被吞掉，诱饵形状就落库了（fail-open）。
  const REQUIRED_TABLES = ['memories', 'operation_keys', 'state_kv', 'audit_logs']
  const assertNoDuplicateDefinitions = (schemaText) => {
    const masked = maskSqlComments(String(schemaText ?? ''))
    for (const t of REQUIRED_TABLES) {
      if (canonicalTableDdl(masked, t) === null) {
        throw new RuntimeError('E_SCHEMA_MISSING',
          `schema 里 ${t} 的规范建表语句缺失或重复定义，已阻断（避免把诱饵形状落库）`)
      }
      // ALTER 同样可能带库名限定（main./"main"./'main'./[main].），匹配器必须与 CREATE 用同一套限定规则，
      // 否则 `ALTER TABLE main.memories ADD COLUMN ...` 会整条漏过（实测可加列并落库）。
      const qualAlt = `((["'\`\\[]?(main|temp|aux)["'\`\\]]?)\\s*\\.\\s*)?`
      const alterRe = new RegExp(
        `alter\\s+table\\s+${qualAlt}["'\`\\[]?${t}["'\`\\]]?\\s+([^;]*)`, 'gi',
      )
      // 授权体必须是 schema.sql 里**实际存在**的那两条 ALTER 的规范化逐字匹配（不接受前缀）。
      const allowedAlterBodies = new Set([
        'add column extraction_status text not null default \'unknown\'',
        'add column evaluation_status text not null default \'unknown\'',
      ])
      let am = alterRe.exec(masked)
      while (am) {
        // 捕获组因加了限定前缀而整体后移：ALTER 体永远是最后一组
        const body = String(am[am.length - 1]).toLowerCase().replace(/\s+/g, ' ').trim()
        const allowed = t === 'memories' && allowedAlterBodies.has(body)
        if (!allowed) {
          throw new RuntimeError('E_SCHEMA_UNSUPPORTED_ALTER',
            `schema 里含未授权的 ALTER TABLE ${t}（${body.slice(0, 48)}）：必备表结构变更必须改 schema.sql 本体，已阻断`)
        }
        am = alterRe.exec(masked)
      }
    }
  }
  if (!tableExists(db, 'memories')) {
    assertNoDuplicateDefinitions(fs.readFileSync(resolved, 'utf8'))
    applyAndReset()
    return { mode: 'fresh' }
  }
  // D-2/D-6：升级路径同样要做这份自检——否则同一份"重复定义 memories"的 schema 会出现
  // fresh 拒绝、升级放行的相反结论（memories 在升级分支里本来不取规范语句）。
  assertNoDuplicateDefinitions(fs.readFileSync(resolved, 'utf8'))
  const added = []
  for (const [table, col, ddl] of [
    ['memories', 'extraction_status', `ALTER TABLE memories ADD COLUMN extraction_status TEXT NOT NULL DEFAULT 'unknown'`],
    ['memories', 'evaluation_status', `ALTER TABLE memories ADD COLUMN evaluation_status TEXT NOT NULL DEFAULT 'unknown'`],
    ['memories', 'operation_id', `ALTER TABLE memories ADD COLUMN operation_id TEXT`],
  ]) {
    if (tableExists(db, table) && !columnExists(db, table, col)) {
      try { db.exec(ddl); added.push(`${table}.${col}`) } catch (e) {
        // 并发迁移下另一实例可能刚加过：按幂等处理
        if (!/duplicate column name/i.test(String(e.message))) throw e
      }
    }
  }
  // D-1/D-2：升级分支必须用 schema.sql 的**规范建表语句**（单一真相源），
  // 不能再手写一份——手写版与规范版文本不同，会被"逐字比对"判成缺约束，导致 v0 升级永远失败。
  const canonicalSchema = fs.readFileSync(schemaPath ?? fileURLToPath(new URL('../schema.sql', import.meta.url)), 'utf8')
  const canonicalOperationKeys = canonicalTableDdl(canonicalSchema, 'operation_keys')
  if (canonicalOperationKeys) {
    // N-6：自定义 schema 可能没有 IF NOT EXISTS；表已存在时按幂等处理（后续形状校验仍会判合规性）
    try { db.exec(canonicalOperationKeys) } catch (e) {
      if (!/already exists/i.test(String(e.message))) throw e
    }
  } else {
    // 规范文本缺失属程序缺陷：宁可显式失败，也不要静默建一张不合规的表
    throw new RuntimeError('E_SCHEMA_MISSING', 'schema.sql 里找不到 operation_keys 的规范建表语句')
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_operation_keys_status ON operation_keys(status, updated_at)`)
  // D-5：其余必备表也必须用 schema.sql 的规范语句（与 operation_keys 同源），不能再手写一份
  const supplemental = ['state_kv', 'audit_logs'].map((t) => {
    const ddl = canonicalTableDdl(canonicalSchema, t)
    if (!ddl) throw new RuntimeError('E_SCHEMA_MISSING', `schema.sql 里找不到 ${t} 的规范建表语句`)
    return ddl
  })
  for (const ddl of supplemental) {
    try { db.exec(ddl) } catch (e) {
      if (!/already exists/i.test(String(e.message))) throw e
    }
  }
  // 旧库若已有 audit_logs 但缺列（历史形态），逐列补齐
  for (const [col, ddl] of [
    ['target_type', 'ALTER TABLE audit_logs ADD COLUMN target_type TEXT'],
    ['target_id', 'ALTER TABLE audit_logs ADD COLUMN target_id TEXT'],
    ['actor', 'ALTER TABLE audit_logs ADD COLUMN actor TEXT'],
    ['prev_hash', 'ALTER TABLE audit_logs ADD COLUMN prev_hash TEXT'],
    ['hash', 'ALTER TABLE audit_logs ADD COLUMN hash TEXT'],
  ]) {
    if (columnExists(db, 'audit_logs', 'id') && !columnExists(db, 'audit_logs', col)) {
      try { db.exec(ddl) } catch (e) { if (!/duplicate column name/i.test(String(e.message))) throw e }
    }
  }
  return { mode: 'upgrade', added }
}
/**
 * 规范化建表语句：去掉注释、统一小写、折叠空白。
 * F-1/F-2：文本正则永远可以被"等价但不同"的写法绕开，因此约束判定改为
 * **与 schema.sql 的规范建表语句逐字比对**（忽略注释/大小写/空白）。任何偏离都视为不合规。
 */
export function normalizeDdl(sql) {
  // 归一化规则（只用于"与规范 DDL 比对"）：
  //   注释整段丢弃；单引号字符串**原样保留**（含大小写与空白，承载枚举值等语义）；
  //   引号标识符去掉引号保留内容（SQLite 里加不加引号是同一标识符）；
  //   结构部分统一小写、移除空白；剥掉 main./temp./aux. 库名限定（sqlite_master 会丢掉它）。
  const src = maskSqlComments(String(sql ?? ''))
  let out = ''
  for (let i = 0; i < src.length;) {
    const ch = src[i]
    if (ch === "'") {
      const begin = i
      i += 1
      while (i < src.length) {
        if (src[i] === "'") { if (src[i + 1] === "'") { i += 2; continue } i += 1; break }
        i += 1
      }
      out += src.slice(begin, i)   // 字面量原样保留
      continue
    }
    if (ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch
      i += 1
      while (i < src.length && src[i] !== close) { if (!/\s/.test(src[i])) out += src[i].toLowerCase(); i += 1 }
      i += 1
      continue
    }
    if (!/\s/.test(ch)) out += ch.toLowerCase()
    i += 1
  }
  // 库名限定可能带引号（`'main'.` / `"main".` / `[main].` / `` `main`. ``）：单引号在限定位置是标识符而非字符串，
  // 因此剥离正则必须覆盖四种引号，否则 `'main'.'t'` 会与 `t` 判成不等价（误拒 + 绕过守卫同源）。
  // 表名同样可能用单引号包裹（SQLite 视作标识符），这里一并去掉引号，使两侧可比。
  return out
    .replace(/^createtable(ifnotexists)?["'`\[]?(main|temp|aux)["'`\]]?\./, 'createtable$1')
    .replace(/^createtable(ifnotexists)?'([A-Za-z_][A-Za-z0-9_]*)'/, 'createtable$1$2')
}
export function canonicalTableDdl(schemaText, table) {
  const raw = String(schemaText ?? '')
  // 注释掩码：把 -- 与 /* */ 等长替换成空格，索引不变、词法不被注释打断
  const src = maskSqlComments(raw)
  const q = '["\`\\[\']?'
  const qEnd = '["\`\\]\']?'
  // 库名/表名的引号类必须**一致**：上一版库名类漏了单引号，`'main'.'memories'` 因此绕过守卫
  const qual = `((["\`\\[\']?(main|temp|aux)["\`\\]\']?)\\s*\\.\\s*)?`
  const re = new RegExp(`create\\s+table\\s+(if\\s+not\\s+exists\\s+)?${qual}${q}${table}${qEnd}\\s*\\(`, 'i')
  let m = null
  for (let p2 = 0; p2 < src.length;) {
    const ch = src[p2]
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch
      p2 += 1
      while (p2 < src.length) {
        if (src[p2] === close) { if (close === "'" && src[p2 + 1] === "'") { p2 += 2; continue } p2 += 1; break }
        p2 += 1
      }
      continue
    }
    const mm = re.exec(src.slice(p2, p2 + 300))
    if (mm && mm.index === 0) { m = { index: p2, 0: mm[0] }; break }
    p2 += 1
  }
  if (!m) return null
  // 同一张表定义两次 → fail-closed（返回 null）。计数同样在掩码文本上做。
  {
    const defRe = re
    let count = 0
    for (let p2 = 0; p2 < src.length;) {
      const ch = src[p2]
      if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
        const close = ch === '[' ? ']' : ch
        p2 += 1
        while (p2 < src.length) {
          if (src[p2] === close) { if (close === "'" && src[p2 + 1] === "'") { p2 += 2; continue } p2 += 1; break }
          p2 += 1
        }
        continue
      }
      const mm = defRe.exec(src.slice(p2, p2 + 300))
      if (mm && mm.index === 0) { count += 1; if (count > 1) return null; p2 += mm[0].length; continue }
      p2 += 1
    }
  }
  let i = m.index + m[0].length - 1
  let depth = 0
  const start = m.index
  while (i < src.length) {
    const ch = src[i]
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch
      i += 1
      while (i < src.length) {
        if (src[i] === close) { if (close === "'" && src[i + 1] === "'") { i += 2; continue } i += 1; break }
        i += 1
      }
      continue
    }
    if (ch === '(') depth += 1
    if (ch === ')') { depth -= 1; if (depth === 0) return src.slice(start, i + 1) }
    i += 1
  }
  return null
}

/** 把 SQL 注释等长替换成空格（索引不变），字符串与引号标识符原样保留 */
export function maskSqlComments(sql) {
  const s2 = String(sql ?? '')
  let out = ''
  for (let i = 0; i < s2.length;) {
    const ch = s2[i]
    if (ch === '-' && s2[i + 1] === '-') {
      const begin = i
      while (i < s2.length && s2[i] !== '\n') i += 1
      out += ' '.repeat(i - begin)
      continue
    }
    if (ch === '/' && s2[i + 1] === '*') {
      const begin = i
      i += 2
      while (i < s2.length && !(s2[i] === '*' && s2[i + 1] === '/')) i += 1
      i += 2
      out += ' '.repeat(Math.min(i, s2.length) - begin)
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch
      const begin = i
      i += 1
      while (i < s2.length) {
        if (s2[i] === close) { if (close === "'" && s2[i + 1] === "'") { i += 2; continue } i += 1; break }
        i += 1
      }
      out += s2.slice(begin, i)
      continue
    }
    out += ch
    i += 1
  }
  return out
}




/**
 * 行为探针：按真实列构造一条"其余列都合法"的插入，只让目标列违规。
 * 返回 'present'（约束确实拦住了目标列）/ 'missing'（没拦住）/ 'inconclusive'（对照插入也失败，
 * 说明表里还有别的约束在拦，不能据此下结论——例如额外列自带 CHECK）。
 */
function probeConstraint(db, table, overrides, expectPattern) {
  const cols = readWithRetry(() => db.prepare(`PRAGMA table_info(${table})`).all())
  const build = (ov) => {
    const names = []
    const values = []
    for (const c of cols) {
      if (Object.prototype.hasOwnProperty.call(ov, c.name)) continue
      if (c.pk > 0 && String(c.type).toUpperCase().includes('INT')) continue
      names.push(c.name)
      const t = String(c.type).toUpperCase()
      values.push(t.includes('INT') || t.includes('REAL') ? 0 : '__probe')
    }
    for (const [k, v] of Object.entries(ov)) { names.push(k); values.push(v) }
    return { sql: `INSERT INTO ${table} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`, values }
  }
  const attempt = (ov) => {
    const wasInTx = db.isTransaction === true
    const { sql, values } = build(ov)
    db.exec('SAVEPOINT mc_probe')
    let outcome = 'ok'
    try { db.prepare(sql).run(...values) } catch (e) {
      const msg = String(e && e.message)
      if (/database is locked|SQLITE_BUSY/i.test(msg)) outcome = 'busy'
      else if (expectPattern.test(msg)) outcome = 'target'
      else outcome = 'other'
    } finally {
      try { db.exec('ROLLBACK TO mc_probe') } catch { /* ignore */ }
      try { db.exec('RELEASE mc_probe') } catch { /* ignore */ }
      if (!wasInTx && db.isTransaction === true) { try { db.exec('ROLLBACK') } catch { /* ignore */ } }
    }
    return outcome
  }
  // 对照：把目标列改成合法值，其余不变
  const control = attempt(overrides.control)
  if (control === 'busy') return 'inconclusive'
  if (control !== 'ok') return 'inconclusive'          // 别的约束在拦 → 无法判定
  const probe = attempt(overrides.probe)
  if (probe === 'busy') return 'inconclusive'
  return probe === 'target' ? 'present' : 'missing'
}

/** 校验结构形状与**关键约束**；返回缺失项清单（不抛错，调用方决定如何处置） */
export function validateSchema(db, options = {}) {
  // schemaText 用于"规范 DDL 比对"；调用方可传入，默认读仓库内的 core/schema.sql
  let schemaText = options.schemaText
  if (schemaText === undefined) {
    try { schemaText = fs.readFileSync(options.schemaPath ?? fileURLToPath(new URL('../schema.sql', import.meta.url)), 'utf8') } catch {
      // D-4：调用方**显式**给了 schemaPath 却读不到 → fail-closed（不能静默退回探针）。
      // 没给路径（用内置 schema）读不到才允许退回 null（由多哨兵探针独立守住）。
      schemaText = options.schemaPath ? '' : null
    }
  }
  const requiredTables = ['memories', 'operation_keys', 'state_kv', 'audit_logs']
  const requiredCols = {
    memories: ['id', 'memory_type', 'gist', 'detail', 'status', 'sensitivity', 'cloud_policy',
      'extraction_status', 'evaluation_status', 'operation_id'],
    operation_keys: ['scope_type', 'scope_id', 'operation_id', 'status', 'result_ref', 'error_code', 'created_at', 'updated_at'],
    audit_logs: ['id', 'at', 'action', 'target_type', 'target_id', 'actor', 'detail', 'prev_hash', 'hash'],
    state_kv: ['k', 'v', 'updated_at'],
  }
  const notNullCols = {
    // 与 core/schema.sql 一致：detail/quote 按设计可为空（"永不删除/不改写"，不要求非空）
    memories: ['id', 'memory_type', 'gist', 'epistemic_status', 'origin', 'status', 'sensitivity'],
    operation_keys: ['scope_type', 'scope_id', 'operation_id', 'status', 'created_at', 'updated_at'],
    audit_logs: ['id', 'at', 'action'],
    state_kv: ['k'],
  }
  const missingTables = requiredTables.filter((t) => !tableExists(db, t))
  const missingCols = []
  const missingNotNull = []
  const missingConstraints = []

  for (const [table, cols] of Object.entries(requiredCols)) {
    if (!tableExists(db, table)) continue
    for (const col of cols) if (!columnExists(db, table, col)) missingCols.push(`${table}.${col}`)
  }
  // F-04：非空约束
  for (const [table, cols] of Object.entries(notNullCols)) {
    if (!tableExists(db, table)) continue
    const info = readWithRetry(() => db.prepare(`PRAGMA table_info(${table})`).all())
    const nn = new Set(info.filter((c) => c.notnull === 1 || c.pk > 0).map((c) => c.name))
    for (const col of cols) if (!nn.has(col)) missingNotNull.push(`${table}.${col}`)
  }
  const shapeOk = missingTables.length === 0 && missingCols.length === 0

  if (shapeOk) {
    // F-04/D-1：CHECK 约束改用**静态解析建表 SQL** 判定。
    // N-2：先剥掉 SQL 注释（否则把 CHECK 写进注释就能骗过判定 → fail-open）
    const ddl = String(readWithRetry(() => db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='operation_keys'").get())?.sql ?? '')
    // F-1/F-2：文本正则总能用"等价但不同"的写法绕开，因此改判**建表语句是否与 schema.sql 规范一致**
    // （忽略注释、大小写、空白）。任何偏离都视为不合规——包括把 CHECK 藏进注释/标识符/生成列，
    // 以及改写枚举顺序、换一种非空写法等。规范化后逐字比较，不给"看起来像"留空间。
    const canonicalTable = canonicalTableDdl(schemaText, 'operation_keys')
    let ddlMatchesCanonical = null
    if (canonicalTable) {
      // sqlite_master 会丢掉 "IF NOT EXISTS"；规范化后已无空白，按无空格形态去掉
      const canonNorm = normalizeDdl(canonicalTable)
        .replace('createtableifnotexists', 'createtable')
        .replace('createindexifnotexists', 'createindex')
      // 注：早期候选版升级分支写出的"紧凑版"DDL 与本规范 DDL **规范化后完全相同**
      // （空白全部移除后逐字一致），因此不需要额外白名单——那会是一段永不生效的死代码。
      const actual = normalizeDdl(ddl)
      ddlMatchesCanonical = actual === canonNorm
    } else if (schemaText !== null && schemaText !== undefined) {
      // N-5：调用方**显式**给了 schema 文本却取不出规范建表语句 → 视为无法核验约束（fail-closed），
      // 不能静默退回探针并返回 ok。
      ddlMatchesCanonical = false
    }
    // 行为判定作为**补充证据**：即使 DDL 一致，也要确认约束真的在拦截（触发器/编译选项等可能让它失效）。
    const junkStatuses = ['BOGUS', 'anything', 'zzz-invalid', '', 'PENDING ']
    const statusProbes = junkStatuses.map((v) => probeConstraint(db, 'operation_keys',
      { control: { status: 'pending' }, probe: { status: v } }, /CHECK constraint failed/i))
    const probeStatus = statusProbes.includes('missing') ? 'missing'
      : statusProbes.every((r) => r === 'inconclusive') ? 'inconclusive' : 'present'
    const probeSucceeded = probeConstraint(db, 'operation_keys',
      { control: { status: 'pending', result_ref: 'ref-1' }, probe: { status: 'succeeded', result_ref: '' } },
      /CHECK constraint failed/i)
    // 判定：DDL 必须与规范一致（无法比对时才退回探针）；探针观察到"没拦住"一律算缺。
    const hasStatusEnum = (ddlMatchesCanonical === null ? probeStatus !== 'missing' : ddlMatchesCanonical)
      && probeStatus !== 'missing'
    const hasSucceededRef = (ddlMatchesCanonical === null ? probeSucceeded !== 'missing' : ddlMatchesCanonical)
      && probeSucceeded !== 'missing'
    if (!hasStatusEnum) missingConstraints.push('operation_keys.status CHECK')
    if (!hasSucceededRef) missingConstraints.push('operation_keys succeeded⇒result_ref')
    // F-04：主键（operation_keys 三列）
    const pk = readWithRetry(() => db.prepare('PRAGMA table_info(operation_keys)').all()).filter((c) => c.pk > 0).map((c) => c.name).sort()
    if (JSON.stringify(pk) !== JSON.stringify(['operation_id', 'scope_id', 'scope_type'])) {
      missingConstraints.push(`operation_keys 主键=${JSON.stringify(pk)}`)
    }
    // F-04：状态枚举 CHECK（应拒绝非法值）
    const idx = readWithRetry(() => db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_operation_keys_status'").get())
    if (!idx) missingConstraints.push('idx_operation_keys_status')
  }
  // D-5：state_kv **从不被 ALTER**，因此可以像 operation_keys 一样逐字比对（含列属性，而不仅是列名）。
  // 抽不出规范 DDL 时必须与 operation_keys 同样 **fail-closed**（实测：前缀空白超过定窗会让抽取返回 null，
  // 若此时直接跳过，篡改过的表就会被放行）。
  if (schemaText && tableExists(db, 'state_kv')) {
    const canonicalKv = canonicalTableDdl(schemaText, 'state_kv')
    const actualKv = String(readWithRetry(() => db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='state_kv'").get())?.sql ?? '')
    const norm = (s) => normalizeDdl(s).replace('createtableifnotexists', 'createtable')
    if (!canonicalKv || norm(actualKv) !== norm(canonicalKv)) {
      missingConstraints.push('state_kv 建表语句与规范不一致')
    }
  }

  return {
    missingTables, missingCols, missingNotNull, missingConstraints,
    ok: missingTables.length === 0 && missingCols.length === 0 && missingNotNull.length === 0
      && missingConstraints.length === 0,
  }
}

/** 把校验结果拼成可读消息 */
function describeShape(shape) {
  const parts = []
  if (shape.missingTables.length) parts.push(`缺表 [${shape.missingTables.join(',')}]`)
  if (shape.missingCols.length) parts.push(`缺列 [${shape.missingCols.slice(0, 8).join(',')}]`)
  if (shape.missingNotNull?.length) parts.push(`缺非空约束 [${shape.missingNotNull.slice(0, 8).join(',')}]`)
  if (shape.missingConstraints?.length) parts.push(`缺关键约束 [${shape.missingConstraints.slice(0, 6).join('; ')}]`)
  return parts.join('；')
}

/**
 * 初始化或迁移数据库。失败时抛 RuntimeError，调用方必须阻断业务启动。
 */
export function prepareDatabase({ dbPath, schemaPath = null, now = Date.now() } = {}) {
  if (!dbPath) throw new RuntimeError('E_RUNTIME_NO_PATH', 'dbPath 必填')
  // D4：schema 路径必须相对本文件解析，不能依赖 cwd
  const resolvedSchema = schemaPath ?? fileURLToPath(new URL('../schema.sql', import.meta.url))
  if (!fs.existsSync(resolvedSchema)) {
    throw new RuntimeError('E_SCHEMA_MISSING', `找不到 schema 文件：${resolvedSchema}`)
  }
  const existedBefore = fs.existsSync(dbPath)
  // N-3：打开失败必须给域码（无写权限、父目录不存在等），不要漏出裸 ERR_SQLITE_ERROR
  let db
  try {
    db = openDatabase(dbPath)
  } catch (e) {
    throw new RuntimeError('E_DB_OPEN_FAILED',
      `无法打开数据库：${String(e.message).slice(0, 160)}`, { cause: e, dbPath })
  }
  try {
    // D-2：schema.sql 里的 journal_mode=WAL 位于迁移事务内，SQLite 会**静默忽略**（不报错但模式不变）。
    // 必须在 BEGIN 之前显式设置并校验返回值，否则库一直是 rollback journal，读者持读锁时写者 COMMIT 会失败。
    try {
      const mode = readWithRetry(() => db.prepare('PRAGMA journal_mode = WAL').get().journal_mode)
      if (String(mode).toLowerCase() !== 'wal') {
        db.close?.()
        throw new RuntimeError('E_WAL_UNAVAILABLE', `无法启用 WAL（实际模式：${String(mode)}），已阻断启动`)
      }
    } catch (e) {
      if (e instanceof RuntimeError) throw e
      db.close?.()
      throw new RuntimeError('E_WAL_UNAVAILABLE', `启用 WAL 失败：${String(e.message)}`, { cause: e })
    }
    const current = readUserVersion(db)

    if (current > SCHEMA_VERSION) {
      db.close?.()
      throw new RuntimeError('E_SCHEMA_TOO_NEW',
        `数据库 schema 版本 ${current} 高于本程序支持的 ${SCHEMA_VERSION}，已阻断启动`, { current, supported: SCHEMA_VERSION })
    }

    let backupPath = null
    if (current < SCHEMA_VERSION) {
      // 并发 init 时 BEGIN/COMMIT 都可能撞 BUSY：有界重试，不能把竞争暴露成 E_TX_COMMIT。
      const sleep = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) } catch { /* ignore */ } }
      // F-03：快照必须在**事务外**生成（SQLite 禁止事务内 VACUUM），且失败即阻断，不得静默降级为裸复制
      if (existedBefore && fs.statSync(dbPath).size > 0 && !backupPath) {
        backupPath = `${dbPath}.bak-${new Date(now).toISOString().replace(/[:.]/g, '-')}`
        try {
          db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`)
        } catch (e) {
          // 快照失败必须显式阻断，并且关掉连接，避免调用方无法清理临时库
          db.close?.()
          throw new RuntimeError('E_BACKUP_FAILED', `迁移前快照失败：${String(e.message).slice(0, 160)}`, { cause: e, backupPath })
        }
        const sized = fs.existsSync(backupPath) ? fs.statSync(backupPath).size : 0
        if (sized <= 0) {
          db.close?.()
          throw new RuntimeError('E_BACKUP_FAILED', `迁移前快照失败（文件为空）：${backupPath}`)
        }
      }
      let lastError = null
      let done = false
      for (let attempt = 1; attempt <= 6 && !done; attempt += 1) {
        // 上一轮可能留下悬挂事务（ROLLBACK 失败等），先清干净再 BEGIN，否则会报
        // "cannot start a transaction within a transaction"
        try { db.exec('ROLLBACK') } catch { /* 没有悬挂事务 */ }
        try {
          db.exec('BEGIN IMMEDIATE')
        } catch (e) {
          lastError = e
          sleep(Math.min(200, 10 * 2 ** (attempt - 1)))
          continue
        }
        try {
          // 另一实例可能已完成迁移：进入事务后重新读取版本
          const verNow = readWithRetry(() => db.prepare('PRAGMA user_version').get().user_version)
          if (verNow >= SCHEMA_VERSION) {
            db.exec('COMMIT')
            done = true
            break
          }
          applySchema(db, resolvedSchema)
          const shape = validateSchema(db, { schemaPath: resolvedSchema })
          if (!shape.ok) {
            throw new Error(`迁移后结构不完整：${describeShape(shape)}`)
          }
          setUserVersion(db, SCHEMA_VERSION)
          db.exec('COMMIT')
          done = true
        } catch (e) {
          lastError = e
          try { db.exec('ROLLBACK') } catch { /* ignore */ }
          if (!/database is locked|SQLITE_BUSY/i.test(String(e.message))) {
            db.close?.()
            throw new RuntimeError('E_MIGRATION_FAILED',
              `迁移失败，已阻断启动：${String(e.message)}${backupPath ? `（备份见 ${backupPath}）` : ''}`,
              { cause: e, backupPath })
          }
          sleep(Math.min(200, 10 * 2 ** (attempt - 1)))
        }
      }
      if (!done) {
        db.close?.()
        throw new RuntimeError('E_MIGRATION_FAILED',
          `迁移失败（并发竞争重试耗尽）：${String(lastError && lastError.message).slice(0, 200)}${backupPath ? `（备份见 ${backupPath}）` : ''}`,
          { cause: lastError, backupPath })
      }
      // 迁移后形状校验已在事务内完成
    }

    // 裁决：全局 PRAGMA 不改，但 Mind Core 连接必须 busy_timeout=0（由应用统一控制重试预算）。
    // schema.sql 里有 `PRAGMA busy_timeout = 5000`，执行 schema 会把它带到本连接上——
    // 实测这会让锁竞争时单次 BEGIN 阻塞 5.5s，使 §3.2 的时间预算失效。
    const btAfter = readWithRetry(() => db.prepare('PRAGMA busy_timeout').get().timeout)
    if (Number(btAfter) !== 0) {
      db.exec('PRAGMA busy_timeout = 0')
      const btNow = readWithRetry(() => db.prepare('PRAGMA busy_timeout').get().timeout)
      if (Number(btNow) !== 0) {
        throw new RuntimeError('E_BUSY_TIMEOUT_NOT_ZERO',
          `Mind Core 连接要求 busy_timeout=0，实际为 ${String(btNow)}`, { busyTimeout: btNow })
      }
    }
    // 已是当前版本也必须校验形状：v1 库被删表/改列时要给域错误码并阻断，而不是首写抛裸 SQLITE 错
    if (current === SCHEMA_VERSION) {
      const shape = validateSchema(db, { schemaPath: resolvedSchema })
      if (!shape.ok) {
        db.close?.()
        // 契约校验完全依赖静态解析（确定性），不再有"探针撞锁"这条路：
        // 因此这里只报 E_SCHEMA_INVALID；E_SCHEMA_BUSY 已移除（N-5：不可达码不再保留）
        throw new RuntimeError('E_SCHEMA_INVALID',
          `数据库结构不完整（${describeShape(shape)}），已阻断启动`)
      }
    }
  return { db, migratedFrom: current, schemaVersion: SCHEMA_VERSION, backupPath }
  } catch (e) {
    // 任何失败都必须关闭连接：否则 WAL 句柄泄漏会拖住后续连接（实测导致判据套件超时）
    try { db.close?.() } catch { /* ignore */ }
    throw e
  }
}

/**
 * 默认"业务结果"探测（D2）：不能只看 operation_keys.result_ref —— 它与终态由同一条 UPDATE 写入，
 * 因此"业务行已落、终态未写"这种真实原子性违规永远探测不到。
 * 改为查业务表：memories.operation_id 命中即说明业务已落地。
 */
export function businessResultProbe(db) {
  // 限定 scope，并排除已删除行：否则 opId 跨 scope 撞号或已删记忆会被误判成"业务已落地"
  const byOp = db.prepare(
    `SELECT 1 AS hit FROM memories
      WHERE operation_id = ? AND scope_type = ? AND status <> 'deleted' LIMIT 1`,
  )
  const byRef = db.prepare(
    `SELECT result_ref FROM operation_keys WHERE scope_type=? AND scope_id=? AND operation_id=?`,
  )
  return (key) => {
    // F-2：writeMemory 至今把幂等键写成 global，而业务行带 tags.scopeType。
    // 因此 scope_type 相同即视为同一域（memories 没有 scope_id 列，无法再细分，已在文档声明）。
    if (byOp.get(key.operationId, key.scopeType)) return true
    const row = byRef.get(key.scopeType, key.scopeId, key.operationId)
    return Boolean(row && row.result_ref)
  }
}

/**
 * 启动一个可用的 Mind Core 实例。
 * 顺序：迁移 → 身份 → 独占锁 → 恢复 pending → 就绪
 */
export function startCore(options = {}) {
  const {
    dbPath, instanceId = null, pid = process.pid, now = Date.now,
    ttlMs = 15000, recoveryWindowMs = 60000, schemaPath = null, autoHeartbeat = true,
  } = options

  const prepared = prepareDatabase({ dbPath, schemaPath, now: now() })
  const { db } = prepared
  // F-3：prepareDatabase 之后到"成功返回"之间的任何异常都必须关闭连接，
  // 否则 Windows 上库文件句柄泄漏：目录不可删、库文件不可替换（实测 E_TX_BUSY_BUDGET 路径即泄漏）。
  try {
  const bootInfo = bootIdentity(now())
  const boot = bootInfo.id

  // 身份（持久，重启后稳定）
  const { identity, created } = ensureIdentity(db, { now, pid })
  // P1-03：锁实例 ID 必须是**本次运行的**唯一标识，不能复用持久身份 ID——
  // 否则重启后实例 ID 相同，锁残留/PID 复用判定会产生歧义（v4.2 要求二者分离）。
  const me = instanceId ?? randomUUID()
  assertIdentity(db, identity.instanceId)

  // 独占锁：普通申请失败后，仅在能证明旧实例已退出时接管
  const bootedAt = new Date(now() - os.uptime() * 1000).toISOString()
  // F-05：补全锁元数据（bootedAt / schemaVersion），供诊断与接管判定
  let lock = acquire(db, { instanceId: me, pid, now, ttlMs, hostBootId: boot, bootedAt, schemaVersion: prepared.schemaVersion })
  let takeover = null
  if (!lock.acquired) {
    takeover = takeoverIfExpired(db, {
      instanceId: me, pid, now, ttlMs, hostBootId: boot, hostBootVerifiable: bootInfo.verifiable === true, bootedAt, schemaVersion: prepared.schemaVersion,
      isPidAlive: (p) => pidAlive(p),
    })
    if (!takeover.acquired) {
      db.close?.()
      throw new RuntimeError('E_LOCK_HELD',
        `另一实例持有写入权（${takeover.reason}），本实例拒绝启动`, { reason: takeover.reason, lock: lock.reason })
    }
  }

  // 取得锁之后才恢复 pending（裁决：完成接管后再恢复）
  let recovery
  let resumeScanned = null
  try {
    recovery = recoverPending(db, {
      olderThanMs: recoveryWindowMs, now, audit,
      hasBusinessResult: options.hasBusinessResult ?? businessResultProbe(db),
    })
    // D11：resumePending 作为"当前持有者能看到哪些 pending"的查询接口接到启动编排里
    try { resumeScanned = resumePending(db, { instanceId: me }).resumed } catch { resumeScanned = null }
  } catch (e) {
    // 启动失败必须清理：释放锁 + 关连接，否则同进程重试会撞 E_LOCK_HELD(not_expired)
    try { release(db, { instanceId: me, now }) } catch { /* ignore */ }
    try { db.close?.() } catch { /* ignore */ }
    throw e
  }

  // P1-04：运行时自己按 5s 周期心跳（设计默认值），不再依赖调用方主动调用。
  // 用 unref 让定时器不阻止进程退出；close() 里清理。
  let heartbeatTimer = null
  let lastHeartbeatAt = now()
  let heartbeatFailures = 0
  if (autoHeartbeat !== false) {
    heartbeatTimer = setInterval(() => {
      try { heartbeat(db, { instanceId: me, now }); lastHeartbeatAt = now() } catch { heartbeatFailures += 1 }
    }, HEARTBEAT_INTERVAL_MS)
    if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref()
  }

  return {
    db,
    identity,
    identityCreated: created,
    instanceId: me,
    mindId: identity.instanceId,
    hostBootId: boot,
    lock: { acquired: true, tookOver: Boolean(takeover?.acquired), reason: takeover?.reason ?? null },
    recovery,
    resumeScanned,
    bootSource: bootInfo.source,
    bootVerifiable: bootInfo.verifiable === true,
    schema: { version: prepared.schemaVersion, migratedFrom: prepared.migratedFrom, backupPath: prepared.backupPath },
    heartbeat: () => {
      lastHeartbeatAt = now()
      return heartbeat(db, { instanceId: me, now })
    },
    heartbeatInfo: () => ({ intervalMs: HEARTBEAT_INTERVAL_MS, lastAt: lastHeartbeatAt, failures: heartbeatFailures, auto: heartbeatTimer !== null }),
    close() {
      if (heartbeatTimer) { try { clearInterval(heartbeatTimer) } catch { /* ignore */ } heartbeatTimer = null }
      let released = false
      try { release(db, { instanceId: me, now }); released = true } catch { released = false }
      try { db.close?.() } catch { /* 忽略关闭错误 */ }
      return { released }
    },
  }
  } catch (e) {
    try { db.close?.() } catch { /* ignore */ }
    throw e
  }
}

export { audit, beginOperation, completeOperation, runIdempotent, listNeedsReview, inspect, getIdentity, inspectLock, resumePending, isUnusable, DalError }
