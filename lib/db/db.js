/**
 * SQLite 打开 / 迁移 / 事务 / 元数据 / 提交序号。
 *
 * 设计依据：v4.0 §3.2（L-Sem 主库是它自己的真源）、§5.2（sem_commit_seq 单调）、
 * §10.1（三个切点标识）、§13.6（DB_SCHEMA_VERSION）。
 *
 * 平台实测（2026-11-17）：
 * - `DatabaseSync` 支持多语句 exec、FTS5、bm25；
 * - 读取 >2^53 的整数抛 ERR_OUT_OF_RANGE → 本库所有大数用 TEXT。
 */

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { VERSIONS } from '../constants.js'
import { MindError } from '../errors.js'
import { runMigrationSteps, ensureColumns } from './migrations.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const SCHEMA_FILE = path.join(here, 'schema.sql')

export function schemaSql() {
  return fs.readFileSync(SCHEMA_FILE, 'utf8')
}

/**
 * 打开数据库。
 * @param {{file: string, readOnly?: boolean, busyTimeoutMs?: number}} args
 * @returns {DatabaseSync}
 */
export function openDatabase(args) {
  const { file } = args
  if (!file) throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: 'openDatabase 需要 file' })
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  }
  let db
  try {
    db = new DatabaseSync(file, { readOnly: Boolean(args.readOnly) })
  } catch (error) {
    throw new MindError('DATABASE_BUSY', 'DB_LOCKED', { message: `打开数据库失败：${error.message}` })
  }
  if (!args.readOnly) {
    try {
      db.exec('PRAGMA journal_mode = WAL')
      db.exec('PRAGMA synchronous = NORMAL')
      db.exec('PRAGMA foreign_keys = ON')
      db.exec(`PRAGMA busy_timeout = ${Number(args.busyTimeoutMs ?? 5000)}`)
    } catch {
      // 只读介质或受限环境：不阻断打开，由上层判断可用性
    }
  }
  return db
}

/** 读取 schema 版本 */
export function schemaVersion(db) {
  try {
    const row = db.prepare('PRAGMA user_version').get()
    return Number(row?.user_version ?? 0)
  } catch {
    return 0
  }
}

/**
 * 执行迁移（幂等），走附录 H.2 的五步：备份 → 事务执行 → 校验 → 记录 → 失败回滚。
 * 注册表在 `./migrations.js`（1→2→3→4 显式条目）。
 * @param {object} db
 * @param {{dataDir?:string|null, nowMs?:number}} [opts]
 */
export function migrate(db, opts = {}) {
  const from = schemaVersion(db)
  const to = VERSIONS.DB_SCHEMA_VERSION
  return runMigrationSteps(db, {
    from,
    to,
    dataDir: opts.dataDir ?? null,
    nowMs: opts.nowMs,
    schemaSql,
  })
}

/** 打开 + 迁移，一步到位 */
export function openAndMigrate(args) {
  const db = openDatabase(args)
  if (!args.readOnly) migrate(db, { dataDir: args.dataDir ?? (args.file ? path.dirname(args.file) : null) })
  return db
}

// ── meta ────────────────────────────────────────────────────────
export function getMeta(db, k, fallback = null) {
  try {
    const row = db.prepare('SELECT v FROM meta WHERE k = ?').get(k)
    return row ? row.v : fallback
  } catch {
    return fallback
  }
}

export function setMeta(db, k, v) {
  db.prepare('INSERT INTO meta(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v))
}

export function getMetaNumber(db, k, fallback = 0) {
  const v = getMeta(db, k, null)
  if (v === null) return fallback
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

// ── 事务 ────────────────────────────────────────────────────────
/**
 * 在写事务内执行（BEGIN IMMEDIATE；失败回滚）。
 * @template T
 * @param {DatabaseSync} db
 * @param {() => T} fn
 * @returns {T}
 */
export function withTx(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      /* ignore */
    }
    throw error
  }
}

// ── 提交序号（§5.2：sem_commit_seq 单调，重启不回退）──────────
/**
 * 分配下一个 L-Sem 提交序号。
 * 必须在写事务内调用（withTx），保证与业务写入原子。
 */
export function nextSemCommitSeq(db) {
  const cur = getMetaNumber(db, 'sem_commit_seq', 0)
  const next = cur + 1
  if (!Number.isSafeInteger(next)) {
    throw new MindError('VERSION_CONFLICT', null, { message: 'sem_commit_seq 超出安全整数范围' })
  }
  setMeta(db, 'sem_commit_seq', next)
  return next
}

export function currentSemCommitSeq(db) {
  return getMetaNumber(db, 'sem_commit_seq', 0)
}

// ── 健康检查 ────────────────────────────────────────────────────
export function health(db) {
  const out = { ok: true, schemaVersion: schemaVersion(db), wal: null, tables: 0, fts: false, errors: [] }
  try {
    out.wal = db.prepare('PRAGMA journal_mode').get()?.journal_mode ?? null
  } catch (error) {
    out.errors.push(`journal_mode: ${error.message}`)
  }
  try {
    const row = db.prepare("SELECT count(*) AS c FROM sqlite_master WHERE type IN ('table','view')").get()
    out.tables = Number(row?.c ?? 0)
  } catch (error) {
    out.errors.push(`count tables: ${error.message}`)
  }
  try {
    db.prepare("SELECT count(*) AS c FROM memory_fts").get()
    out.fts = true
  } catch (error) {
    out.errors.push(`fts: ${error.message}`)
  }
  out.ok = out.errors.length === 0
  return out
}

/** 关闭（幂等） */
export function closeDatabase(db) {
  try {
    db.close()
  } catch {
    /* ignore */
  }
}
