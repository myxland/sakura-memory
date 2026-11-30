/**
 * v42 通道 token 轮换（库层）。
 *
 * 目标：给 NapCat / 通用 webhook 这类共享密钥提供「生成 → 轮换 → 旧 token 短期兼容 → 失效」
 * 的库层能力，并且**只落 hash**，不把明文 token 写进数据库、审计事件或日志。
 *
 * 语义：
 * - token 真源是 `channel_tokens` 表；每行只存 `sha256:<hex>` 与可展示前缀；
 * - `rotateChannelToken` 生成新 token（明文只在返回值里出现一次），旧 token 进入
 *   `retired` + `grace_until`；宽限期内仍可用，过期后由惰性清理标为 `expired`；
 * - `revokeChannelToken` 可立即撤销指定版本或全部版本；
 * - `verifyChannelToken` 常量时间比较 hash，返回 active / retired(grace) / expired / revoked；
 * - 首次轮换会把配置里遗留的 `channels.<id>.webhookToken` 明文收编为旧 token 的 hash，
 *   然后把配置里的明文字段清空，只留 `webhookTokenRotated` / `webhookTokenVersion` 元数据；
 * - `channel_token_events` 审计事件只记录动作、版本、前缀，不记录明文；
 * - 本文件不发起任何网络请求。
 *
 * 注意：环境变量 `DSH_MIND_NAPCAT_TOKEN`（qq）与 `DSH_MIND_WEBHOOK_TOKEN` 仍是外部覆盖，
 * 优先级见 `webhook.js`；轮换服务不读取、也不改写环境变量。
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { ulid } from '../util/ids.js'
import { getChannelConfig, setChannelConfig } from './policy.js'

export const TOKEN_HASH_ALGORITHM = 'sha256'
export const DEFAULT_TOKEN_GRACE_MS = 24 * 60 * 60 * 1000
export const MAX_TOKEN_GRACE_MS = 30 * 24 * 60 * 60 * 1000
export const MIN_TOKEN_CHARS = 16
export const MAX_TOKEN_CHARS = 512
export const TOKEN_STATUSES = Object.freeze(['active', 'retired', 'expired', 'revoked'])

const CHANNEL_RE = /^[a-z][a-z0-9_-]{0,31}$/
const TOKEN_PREFIX_CHARS = 8
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS channel_tokens (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    version INTEGER NOT NULL,
    token_hash TEXT NOT NULL,
    token_prefix TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    source TEXT NOT NULL DEFAULT 'generated',
    note TEXT,
    created_at TEXT NOT NULL,
    retired_at TEXT,
    grace_until TEXT,
    expired_at TEXT,
    revoked_at TEXT
  )`)
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_channel_tokens_version ON channel_tokens(channel, version)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_channel_tokens_status ON channel_tokens(channel, status)')
  db.exec(`CREATE TABLE IF NOT EXISTS channel_token_events (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    action TEXT NOT NULL,
    version INTEGER,
    token_prefix TEXT,
    detail_json TEXT,
    created_at TEXT NOT NULL
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_channel_token_events_channel ON channel_token_events(channel, created_at)')
}

function normalizeChannel(channel) {
  const ch = String(channel ?? '').trim().toLowerCase()
  if (!ch) return { ok: false, reason: 'missing_channel' }
  if (!CHANNEL_RE.test(ch)) return { ok: false, reason: 'bad_channel' }
  return { ok: true, channel: ch }
}

function clampGrace(graceMs) {
  const n = Number(graceMs)
  if (!Number.isFinite(n)) return DEFAULT_TOKEN_GRACE_MS
  return Math.max(0, Math.min(MAX_TOKEN_GRACE_MS, Math.trunc(n)))
}

/** 生成高熵 token（默认 32 字节 → base64url 43 字符）。 */
export function generateChannelToken({ bytes = 32 } = {}) {
  const size = Math.max(16, Math.min(64, Math.trunc(Number(bytes) || 32)))
  return randomBytes(size).toString('base64url')
}

/** 只返回可展示前缀；用于日志/UI，不泄露完整 token。 */
export function tokenPrefix(token) {
  const raw = String(token ?? '')
  if (!raw) return ''
  return raw.length <= TOKEN_PREFIX_CHARS ? raw.slice(0, 2) + '...' : raw.slice(0, TOKEN_PREFIX_CHARS) + '...'
}

/** 统一 hash 格式：`sha256:<hex>`。 */
export function hashChannelToken(token) {
  return TOKEN_HASH_ALGORITHM + ':' + createHash('sha256').update(String(token ?? ''), 'utf8').digest('hex')
}

function hashEquals(left, right) {
  const a = String(left ?? '')
  const b = String(right ?? '')
  if (!a.startsWith(TOKEN_HASH_ALGORITHM + ':') || !b.startsWith(TOKEN_HASH_ALGORITHM + ':')) return false
  const ba = Buffer.from(a.slice(TOKEN_HASH_ALGORITHM.length + 1), 'hex')
  const bb = Buffer.from(b.slice(TOKEN_HASH_ALGORITHM.length + 1), 'hex')
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb)
}

function validateNewToken(token) {
  const raw = String(token ?? '')
  if (!raw) return { ok: false, reason: 'missing_token' }
  if (raw.length < MIN_TOKEN_CHARS) return { ok: false, reason: 'token_too_short' }
  if (raw.length > MAX_TOKEN_CHARS) return { ok: false, reason: 'token_too_long' }
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) return { ok: false, reason: 'bad_token' }
  return { ok: true, token: raw }
}

function validateLegacyToken(token) {
  const raw = String(token ?? '')
  if (!raw) return { ok: false, reason: 'missing_token' }
  if (raw.length > MAX_TOKEN_CHARS) return { ok: false, reason: 'token_too_long' }
  if (/[\u0000-\u001f\u007f]/.test(raw)) return { ok: false, reason: 'bad_token' }
  return { ok: true, token: raw }
}

function configuredToken(db, channel) {
  try { return String(getChannelConfig(db)?.channels?.[channel]?.webhookToken ?? '') } catch { return '' }
}

function recordEvent(db, { channel, action, version = null, prefix = '', now = Date.now(), detail = null } = {}) {
  let detailJson = null
  try { detailJson = detail == null ? null : JSON.stringify(detail).slice(0, 1000) } catch { detailJson = null }
  db.prepare('INSERT INTO channel_token_events(id, channel, action, version, token_prefix, detail_json, created_at) VALUES(?,?,?,?,?,?,?)').run(
    'tev_' + ulid(now), channel, String(action), version == null ? null : Number(version), prefix ? String(prefix) : null, detailJson, nowIso(now),
  )
}

function mapToken(row) {
  return {
    version: Number(row.version),
    status: String(row.status),
    source: String(row.source ?? 'generated'),
    tokenPrefix: String(row.token_prefix ?? ''),
    note: row.note ? String(row.note) : null,
    createdAt: row.created_at,
    retiredAt: row.retired_at ?? null,
    graceUntil: row.grace_until ?? null,
    expiredAt: row.expired_at ?? null,
    revokedAt: row.revoked_at ?? null,
    active: String(row.status) === 'active',
  }
}

/**
 * 惰性清理：把已过宽限期的 retired token 标成 expired，并写审计事件。
 * @returns {{ok:boolean, expired:number, versions:number[]}}
 */
export function expireRetiredTokens(db, { channel = null, nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db', expired: 0, versions: [] }
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const text = nowIso(now)
  try {
    ensure(db)
    const rows = channel
      ? db.prepare("SELECT * FROM channel_tokens WHERE channel = ? AND status = 'retired' AND grace_until IS NOT NULL AND grace_until <= ?").all(String(channel), text)
      : db.prepare("SELECT * FROM channel_tokens WHERE status = 'retired' AND grace_until IS NOT NULL AND grace_until <= ?").all(text)
    if (!rows.length) return { ok: true, expired: 0, versions: [] }
    const versions = []
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of rows) {
        db.prepare("UPDATE channel_tokens SET status = 'expired', expired_at = ? WHERE id = ?").run(text, row.id)
        recordEvent(db, { channel: String(row.channel), action: 'expire', version: Number(row.version), prefix: String(row.token_prefix ?? ''), now, detail: { graceUntil: row.grace_until } })
        versions.push(Number(row.version))
      }
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return { ok: false, reason: 'expire_failed', detail: String(error?.message ?? error), expired: 0, versions: [] }
    }
    return { ok: true, expired: rows.length, versions }
  } catch (error) {
    return { ok: false, reason: 'expire_failed', detail: String(error?.message ?? error), expired: 0, versions: [] }
  }
}

/**
 * 生成并激活新 token；旧 active token 默认进入宽限期。
 *
 * @param {object} db
 * @param {{
 *   channel?:string,
 *   graceMs?:number,
 *   nowMs?:number,
 *   token?:string|null,
 *   note?:string,
 *   importLegacy?:boolean,
 * }} opts
 * @returns {{
 *   ok:boolean, channel?:string, version?:number, token?:string, tokenPrefix?:string,
 *   graceMs?:number, graceUntil?:string, retired?:object[], legacyImported?:object|null,
 *   rotatedAt?:string, reason?:string, detail?:string
 * }}
 */
export function rotateChannelToken(db, { channel = 'qq', graceMs = DEFAULT_TOKEN_GRACE_MS, nowMs, token = null, note = '', importLegacy = true } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const norm = normalizeChannel(channel)
  if (!norm.ok) return norm
  const ch = norm.channel
  const grace = clampGrace(graceMs)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const text = nowIso(now)
  const plaintext = token == null ? generateChannelToken() : String(token)
  const checked = validateNewToken(plaintext)
  if (!checked.ok) return checked
  const incomingHash = hashChannelToken(plaintext)
  const prefix = tokenPrefix(plaintext)

  try {
    ensure(db)
    const existing = db.prepare('SELECT version, token_hash FROM channel_tokens WHERE channel = ?').all(ch)
    if (existing.some((row) => hashEquals(row.token_hash, incomingHash))) return { ok: false, reason: 'token_reused', channel: ch }

    const legacy = importLegacy ? configuredToken(db, ch) : ''
    const legacyChecked = legacy ? validateLegacyToken(legacy) : { ok: false }
    const legacyToken = legacyChecked.ok ? legacyChecked.token : ''
    const legacyHash = legacyToken ? hashChannelToken(legacyToken) : null
    if (legacyHash && hashEquals(legacyHash, incomingHash)) return { ok: false, reason: 'token_reused', channel: ch }
    const legacyKnown = Boolean(legacyHash) && existing.some((row) => hashEquals(row.token_hash, legacyHash))

    let nextVersion = existing.reduce((max, row) => Math.max(max, Number(row.version) || 0), 0) + 1
    const retired = []
    let legacyImported = null

    db.exec('BEGIN IMMEDIATE')
    try {
      const actives = db.prepare("SELECT * FROM channel_tokens WHERE channel = ? AND status = 'active' ORDER BY version ASC").all(ch)
      for (const row of actives) {
        const keepGrace = grace > 0
        const graceUntil = keepGrace ? nowIso(now + grace) : null
        db.prepare('UPDATE channel_tokens SET status = ?, retired_at = ?, grace_until = ?, revoked_at = ? WHERE id = ?').run(
          keepGrace ? 'retired' : 'revoked', text, graceUntil, keepGrace ? null : text, row.id,
        )
        recordEvent(db, {
          channel: ch,
          action: keepGrace ? 'retire' : 'revoke',
          version: Number(row.version),
          prefix: String(row.token_prefix ?? ''),
          now,
          detail: { reason: 'rotation', graceUntil },
        })
        retired.push({ version: Number(row.version), status: keepGrace ? 'retired' : 'revoked', graceUntil })
      }

      if (legacyToken && legacyHash && !legacyKnown) {
        const version = nextVersion
        nextVersion += 1
        const graceUntil = grace > 0 ? nowIso(now + grace) : null
        db.prepare(`INSERT INTO channel_tokens(id, channel, version, token_hash, token_prefix, status, source, note, created_at, retired_at, grace_until, expired_at, revoked_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          'ctk_' + ulid(now), ch, version, legacyHash, tokenPrefix(legacyToken), grace > 0 ? 'retired' : 'revoked', 'legacy', 'imported_from_config',
          text, text, graceUntil, null, grace > 0 ? null : text,
        )
        recordEvent(db, { channel: ch, action: 'import_legacy', version, prefix: tokenPrefix(legacyToken), now, detail: { graceUntil } })
        legacyImported = { version, status: grace > 0 ? 'retired' : 'revoked', graceUntil }
      }

      const version = nextVersion
      db.prepare(`INSERT INTO channel_tokens(id, channel, version, token_hash, token_prefix, status, source, note, created_at, retired_at, grace_until, expired_at, revoked_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        'ctk_' + ulid(now), ch, version, incomingHash, prefix, 'active', token == null ? 'generated' : 'provided',
        note ? String(note).slice(0, 200) : null, text, null, null, null, null,
      )
      recordEvent(db, {
        channel: ch,
        action: 'rotate',
        version,
        prefix,
        now,
        detail: { graceMs: grace, importedLegacy: Boolean(legacyImported), source: token == null ? 'generated' : 'provided' },
      })
      db.exec('COMMIT')

      // 明文只留在返回值一次；配置里只保留轮换元数据。
      try {
        setChannelConfig(db, {
          channels: {
            [ch]: {
              webhookToken: '',
              webhookTokenRotated: true,
              webhookTokenVersion: version,
              webhookTokenRotatedAt: text,
            },
          },
        })
      } catch { /* 配置写失败不回滚已生效的 hash；下次轮换仍可继续 */ }

      return {
        ok: true,
        channel: ch,
        version,
        token: plaintext,
        tokenPrefix: prefix,
        hashAlgorithm: TOKEN_HASH_ALGORITHM,
        graceMs: grace,
        ...(grace > 0 ? { graceUntil: nowIso(now + grace) } : {}),
        retired,
        legacyImported,
        rotatedAt: text,
      }
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return { ok: false, reason: 'rotation_failed', detail: String(error?.message ?? error) }
    }
  } catch (error) {
    return { ok: false, reason: 'rotation_failed', detail: String(error?.message ?? error) }
  }
}

/**
 * 校验 token。宽限期内旧 token 返回 `ok:true, retired:true`；过期/撤销返回稳定 reason。
 * @returns {{
 *   ok:boolean, channel?:string, version?:number, status?:string, tokenPrefix?:string,
 *   retired?:boolean, graceUntil?:string, expiresInMs?:number, reason?:string
 * }}
 */
export function verifyChannelToken(db, { channel = 'qq', token = '', nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const norm = normalizeChannel(channel)
  if (!norm.ok) return norm
  const ch = norm.channel
  const raw = String(token ?? '')
  if (!raw) return { ok: false, reason: 'missing_token' }
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  try {
    ensure(db)
    expireRetiredTokens(db, { channel: ch, nowMs: now })
    const rows = db.prepare('SELECT * FROM channel_tokens WHERE channel = ?').all(ch)
    if (!rows.length) return { ok: false, reason: 'no_tokens', channel: ch }
    const incoming = hashChannelToken(raw)
    let matched = null
    for (const row of rows) {
      // 不提前 return，避免按版本顺序泄露匹配位置。
      if (hashEquals(row.token_hash, incoming)) matched = row
    }
    if (!matched) return { ok: false, reason: 'bad_token', channel: ch }
    const base = {
      channel: ch,
      version: Number(matched.version),
      tokenPrefix: String(matched.token_prefix ?? ''),
      status: String(matched.status),
    }
    if (matched.status === 'active') return { ...base, ok: true, retired: false, source: String(matched.source ?? 'generated') }
    if (matched.status === 'retired') {
      const graceUntil = matched.grace_until ? String(matched.grace_until) : null
      const expiresInMs = graceUntil ? Math.max(0, Date.parse(graceUntil) - now) : 0
      return { ...base, ok: true, retired: true, graceUntil, expiresInMs, source: String(matched.source ?? 'generated') }
    }
    if (matched.status === 'revoked') return { ...base, ok: false, reason: 'token_revoked' }
    return { ...base, ok: false, reason: 'token_expired' }
  } catch (error) {
    return { ok: false, reason: 'token_store_error', detail: String(error?.message ?? error) }
  }
}

/**
 * 立即撤销：传 `version` 只撤销该版本，否则撤销该通道全部未撤销 token。
 */
export function revokeChannelToken(db, { channel = 'qq', version = null, nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const norm = normalizeChannel(channel)
  if (!norm.ok) return norm
  const ch = norm.channel
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const text = nowIso(now)
  try {
    ensure(db)
    let rows
    if (version == null) {
      rows = db.prepare("SELECT * FROM channel_tokens WHERE channel = ? AND status IN ('active','retired')").all(ch)
    } else {
      const n = Number(version)
      if (!Number.isInteger(n) || n < 1) return { ok: false, reason: 'bad_version' }
      rows = db.prepare("SELECT * FROM channel_tokens WHERE channel = ? AND version = ? AND status != 'revoked'").all(ch, n)
      if (!rows.length) return { ok: false, reason: 'token_not_found', channel: ch, version: n }
    }
    if (!rows.length) return { ok: true, channel: ch, revoked: 0, versions: [] }
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of rows) {
        db.prepare("UPDATE channel_tokens SET status = 'revoked', revoked_at = ? WHERE id = ?").run(text, row.id)
        recordEvent(db, { channel: ch, action: 'revoke', version: Number(row.version), prefix: String(row.token_prefix ?? ''), now, detail: { reason: 'manual' } })
      }
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return { ok: false, reason: 'revoke_failed', detail: String(error?.message ?? error) }
    }
    return { ok: true, channel: ch, revoked: rows.length, versions: rows.map((row) => Number(row.version)) }
  } catch (error) {
    return { ok: false, reason: 'revoke_failed', detail: String(error?.message ?? error) }
  }
}

/**
 * 该通道是否已有轮换记录（任意状态）。
 * 一旦为 true，webhook 鉴权只认 hash 存储，不再回退到配置明文。
 */
export function hasChannelTokens(db, { channel = 'qq' } = {}) {
  if (!db || typeof db.prepare !== 'function') return false
  const norm = normalizeChannel(channel)
  if (!norm.ok) return false
  try {
    ensure(db)
    return Boolean(db.prepare('SELECT 1 AS x FROM channel_tokens WHERE channel = ? LIMIT 1').get(norm.channel))
  } catch {
    return false
  }
}

/** 列出 token 元数据；默认不返回 hash。 */
export function listChannelTokens(db, { channel = 'qq', status = null, includeHashes = false, nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return []
  const norm = normalizeChannel(channel)
  if (!norm.ok) return []
  const ch = norm.channel
  try {
    ensure(db)
    expireRetiredTokens(db, { channel: ch, nowMs })
    const wanted = status == null ? null : String(status)
    if (wanted && !TOKEN_STATUSES.includes(wanted)) return []
    const rows = wanted
      ? db.prepare('SELECT * FROM channel_tokens WHERE channel = ? AND status = ? ORDER BY version DESC').all(ch, wanted)
      : db.prepare('SELECT * FROM channel_tokens WHERE channel = ? ORDER BY version DESC').all(ch)
    return rows.map((row) => {
      const item = mapToken(row)
      return includeHashes ? { ...item, tokenHash: String(row.token_hash) } : item
    })
  } catch {
    return []
  }
}

/** 单个通道的轮换状态摘要，适合给 UI / 健康检查。 */
export function getChannelTokenStatus(db, { channel = 'qq', nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const norm = normalizeChannel(channel)
  if (!norm.ok) return norm
  const ch = norm.channel
  try {
    ensure(db)
    expireRetiredTokens(db, { channel: ch, nowMs })
    const rows = db.prepare('SELECT * FROM channel_tokens WHERE channel = ? ORDER BY version DESC').all(ch).map(mapToken)
    const counts = Object.fromEntries(TOKEN_STATUSES.map((s) => [s, rows.filter((row) => row.status === s).length]))
    const active = rows.find((row) => row.status === 'active') ?? null
    const retired = rows.filter((row) => row.status === 'retired')
    return {
      ok: true,
      channel: ch,
      hasTokens: rows.length > 0,
      activeVersion: active ? active.version : null,
      activePrefix: active ? active.tokenPrefix : null,
      retiredVersions: retired.map((row) => row.version),
      graceUntil: retired.length ? retired[0].graceUntil : null,
      counts,
      latest: rows[0] ?? null,
    }
  } catch (error) {
    return { ok: false, reason: 'token_store_error', detail: String(error?.message ?? error) }
  }
}

/** 审计事件（不含明文）；用于测试/诊断。 */
export function listChannelTokenEvents(db, { channel = 'qq', limit = 50 } = {}) {
  if (!db || typeof db.prepare !== 'function') return []
  const norm = normalizeChannel(channel)
  if (!norm.ok) return []
  const cap = Math.max(1, Math.min(200, Number(limit) || 50))
  try {
    ensure(db)
    return db.prepare('SELECT * FROM channel_token_events WHERE channel = ? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(norm.channel, cap).map((row) => {
      let detail = null
      try { detail = row.detail_json ? JSON.parse(row.detail_json) : null } catch { detail = null }
      return {
        action: String(row.action),
        version: row.version == null ? null : Number(row.version),
        tokenPrefix: row.token_prefix ? String(row.token_prefix) : null,
        detail,
        createdAt: row.created_at,
      }
    })
  } catch {
    return []
  }
}

/** 轮换服务工厂：固定 db 与时钟，便于路由/测试注入。 */
export function createChannelTokenRotator({ db, now = () => Date.now() } = {}) {
  const clock = () => {
    const ms = Number(now())
    return Number.isFinite(ms) ? ms : Date.now()
  }
  return {
    rotate: (opts = {}) => rotateChannelToken(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
    verify: (opts = {}) => verifyChannelToken(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
    revoke: (opts = {}) => revokeChannelToken(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
    list: (opts = {}) => listChannelTokens(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
    status: (opts = {}) => getChannelTokenStatus(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
    events: (opts = {}) => listChannelTokenEvents(db, opts),
    expire: (opts = {}) => expireRetiredTokens(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
  }
}
