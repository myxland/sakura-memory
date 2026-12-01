/**
 * 数据目录与布局：所有路径的唯一解析入口。
 *
 * 设计依据：v4.0 §10.3（迁移：指针文件放在数据目录之外，环境变量优先级最高）、
 * §10（目录内文件约定）、§5.10（密钥材料不得放在数据目录内、不得进备份）。
 *
 * 解析优先级：DSH_MIND_HOME > 指针文件 > ~/.dsh-mind
 * 约束：本文件不做 IO 之外的判断；不读墙钟以外的外部状态。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FILES, ENV } from '../constants.js'
import { ensureDir, statSafe } from '../util/atomic.js'

/** 默认数据目录名（家目录下） */
const DEFAULT_DIR_NAME = '.dsh-mind'
/** 指针文件（数据目录之外，§10.3） */
const LOCATOR_NAME = '.dsh-mind-location.json'
/** 密钥库目录（数据目录之外，永不进备份，§5.10） */
const KEYSTORE_NAME = '.dsh-mind-keystore'

function homeDir() {
  return process.env.USERPROFILE || process.env.HOME || os.homedir()
}

/** 指针文件路径 */
export function locatorPath() {
  return path.join(homeDir(), LOCATOR_NAME)
}

/**
 * 解析数据目录。
 * @param {{home?: string, env?: Record<string,string|undefined>}} [opts]
 * @returns {{dir: string, source: 'env'|'locator'|'default', locator?: string, movedAt?: string}}
 */
export function resolveHome(opts = {}) {
  const env = opts.env ?? process.env
  const explicit = opts.home ?? env[ENV.home]
  if (explicit && explicit.trim()) {
    return { dir: path.resolve(explicit.trim()), source: 'env' }
  }
  const loc = locatorPath()
  const st = statSafe(loc)
  if (st && st.isFile()) {
    try {
      const raw = JSON.parse(fs.readFileSync(loc, 'utf8'))
      if (raw && typeof raw.root === 'string' && raw.root.trim() && path.isAbsolute(raw.root)) {
        return { dir: path.resolve(raw.root), source: 'locator', locator: loc, movedAt: raw.movedAt }
      }
    } catch {
      // 指针损坏：退回默认，并在诊断里可见（不静默改文件）
    }
  }
  return { dir: path.join(homeDir(), DEFAULT_DIR_NAME), source: 'default' }
}

/** 密钥库目录（可在测试里覆盖） */
export function keystoreDir(opts = {}) {
  const env = opts.env ?? process.env
  const explicit = opts.keystore ?? env.DSH_MIND_KEYSTORE
  if (explicit && explicit.trim()) return path.resolve(explicit.trim())
  return path.join(homeDir(), KEYSTORE_NAME)
}

/**
 * 目录内布局（单一真源；其它模块不得自行拼路径）。
 * @param {string} dir
 */
export function layout(dir) {
  const root = path.resolve(dir)
  return {
    root,
    events: path.join(root, FILES.events),
    ledger: path.join(root, FILES.ledger),
    db: path.join(root, FILES.db),
    persona: path.join(root, FILES.persona),
    notes: path.join(root, FILES.notes),
    appointments: path.join(root, FILES.appointments),
    notesMentions: path.join(root, 'notes-mentions.json'),
    works: path.join(root, FILES.works),
    home: path.join(root, FILES.home),
    instance: path.join(root, FILES.instance),
    lock: path.join(root, '.writer.lock'),
    payloads: path.join(root, FILES.payloadDir),
    backups: path.join(root, FILES.backupDir),
    logs: path.join(root, FILES.logDir),
    trace: path.join(root, FILES.traceDir),
    schema: path.join(root, 'schema-snapshot.sql'),
  }
}

/** 创建数据目录骨架（权限 0700；幂等） */
export function ensureLayout(dir) {
  const L = layout(dir)
  ensureDir(L.root)
  for (const d of [L.payloads, L.backups, L.logs, L.trace]) ensureDir(d)
  return L
}

/** 写迁移指针（放在数据目录之外，§10.3） */
export function writeLocator(root, extra = {}) {
  const from = readLocator()?.root ?? null
  const payload = {
    root: path.resolve(root),
    movedAt: new Date().toISOString(),
    from,
    ...extra,
  }
  ensureDir(path.dirname(locatorPath()))
  const tmp = `${locatorPath()}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, locatorPath())
  return payload
}

export function readLocator() {
  const p = locatorPath()
  if (!statSafe(p)) return null
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch {
    return null
  }
}

/**
 * 安全检查：密钥库不得位于数据目录内（否则会随备份/迁移泄露，§5.10）。
 * @returns {{ok: boolean, reason?: string}}
 */
export function assertKeystoreOutsideDataDir(dataDir, ksDir = keystoreDir()) {
  const a = path.resolve(dataDir)
  const b = path.resolve(ksDir)
  const rel = path.relative(a, b)
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    return { ok: false, reason: '密钥库不能位于数据目录内（会被备份带走）' }
  }
  return { ok: true }
}

/** 网络盘探测（不可靠锁语义的环境一律拒绝多实例，§10.4 第 ④ 条） */
export function looksLikeNetworkFs(dir) {
  const p = path.resolve(dir)
  if (p.startsWith('\\\\') || p.startsWith('//')) return true // UNC
  return false
}
