/**
 * v42 多通道身份合并（库层）。
 *
 * 目标：把同一自然人在不同通道的 sender（qq / wechat / ...）显式归并到同一个
 * `personId`；不按昵称自动合并，不创建任何真实外部账号。
 *
 * 语义：
 * - 绑定是显式的：`bindChannelIdentity({ personId, channel, senderId })`；
 * - `(channel, senderId)` 全局唯一，一个 sender 只能指向一个 person；
 * - 改绑到另一个 person 默认**冲突**，不会静默覆盖；
 * - 冲突可查询（`listIdentityConflicts`）并可显式解决（reassign / dismiss）；
 * - `mergeChannelIdentities` 只搬运通道绑定，不合并人物档案；人物合并仍由
 *   `lib/self/persons.js#mergePersons` 负责。
 *
 * 本文件不发起网络请求，也不读写任何外部账号。
 */
import { ulid } from '../util/ids.js'

const CHANNEL_RE = /^[a-z][a-z0-9_-]{0,31}$/
const MAX_SENDER_CHARS = 128
const MAX_NAME_CHARS = 80
const MAX_LIST = 500
const CONFLICT_STATUSES = new Set(['open', 'resolved', 'dismissed'])

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS channel_identities (
    channel TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    person_id TEXT NOT NULL,
    sender_name TEXT,
    source TEXT NOT NULL DEFAULT 'explicit',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(channel, sender_id)
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_channel_identities_person ON channel_identities(person_id)')
  db.exec(`CREATE TABLE IF NOT EXISTS channel_identity_conflicts (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    existing_person_id TEXT,
    requested_person_id TEXT NOT NULL,
    action TEXT NOT NULL DEFAULT 'bind',
    status TEXT NOT NULL DEFAULT 'open',
    resolution TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  )`)
  db.exec("CREATE INDEX IF NOT EXISTS idx_channel_identity_conflicts_status ON channel_identity_conflicts(status, created_at)")
  db.exec("CREATE INDEX IF NOT EXISTS idx_channel_identity_conflicts_sender ON channel_identity_conflicts(channel, sender_id)")
}

/** @param {{channel?:unknown, senderId?:unknown, senderName?:unknown}} args */
export function normalizeChannelSender({ channel, senderId, senderName = '' } = {}) {
  const ch = String(channel ?? '').trim().toLowerCase()
  if (!ch) return { ok: false, reason: 'missing_channel' }
  if (!CHANNEL_RE.test(ch)) return { ok: false, reason: 'bad_channel' }
  const sid = String(senderId ?? '').trim()
  if (!sid) return { ok: false, reason: 'missing_sender' }
  if (sid.length > MAX_SENDER_CHARS) return { ok: false, reason: 'sender_too_long' }
  if (/[\u0000-\u001f\u007f]/.test(sid)) return { ok: false, reason: 'bad_sender' }
  const name = String(senderName ?? '').trim().slice(0, MAX_NAME_CHARS)
  return { ok: true, channel: ch, senderId: sid, senderName: name }
}

/**
 * 解析 `'qq:10001'` 或 `{ channel, senderId }`。
 */
export function normalizeSenderRef(ref) {
  if (typeof ref === 'string') {
    const idx = ref.indexOf(':')
    if (idx <= 0 || idx === ref.length - 1) return { ok: false, reason: 'bad_sender_ref' }
    return normalizeChannelSender({ channel: ref.slice(0, idx), senderId: ref.slice(idx + 1) })
  }
  if (ref && typeof ref === 'object') return normalizeChannelSender(ref)
  return { ok: false, reason: 'bad_sender_ref' }
}

function personRecord(db, personId) {
  try {
    const row = db.prepare('SELECT id, status, profile_json FROM persons WHERE id = ?').get(String(personId))
    if (!row) return { ok: false, reason: 'person_not_found' }
    let canonicalPersonId = null
    if (String(row.status ?? '') === 'merged') {
      try {
        const profile = JSON.parse(row.profile_json || '{}')
        canonicalPersonId = profile?.merged_into ? String(profile.merged_into) : null
      } catch { canonicalPersonId = null }
    }
    return { ok: true, id: row.id, status: row.status ?? null, canonicalPersonId }
  } catch (error) {
    return { ok: false, reason: 'person_lookup_failed', detail: String(error?.message ?? error) }
  }
}

function personState(db, personId) {
  const record = personRecord(db, personId)
  if (!record.ok) return record
  if (record.status === 'merged') return { ok: false, reason: 'person_merged', canonicalPersonId: record.canonicalPersonId }
  return { ok: true, id: record.id, status: record.status }
}

function mapIdentity(row) {
  return {
    channel: String(row.channel),
    senderId: String(row.sender_id),
    senderName: String(row.sender_name ?? ''),
    personId: String(row.person_id),
    source: String(row.source ?? 'explicit'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapConflict(row) {
  return {
    id: String(row.id),
    channel: String(row.channel),
    senderId: String(row.sender_id),
    existingPersonId: row.existing_person_id ? String(row.existing_person_id) : null,
    requestedPersonId: String(row.requested_person_id),
    action: String(row.action ?? 'bind'),
    status: String(row.status ?? 'open'),
    resolution: row.resolution ? String(row.resolution) : null,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? null,
  }
}

function recordConflict(db, { channel, senderId, existingPersonId, requestedPersonId, nowMs }) {
  const now = nowIso(nowMs)
  const open = db.prepare(
    "SELECT * FROM channel_identity_conflicts WHERE channel = ? AND sender_id = ? AND existing_person_id = ? AND requested_person_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 1",
  ).get(channel, senderId, existingPersonId, requestedPersonId)
  if (open) return { ...mapConflict(open), duplicate: true }
  const id = 'cid_' + ulid(Number.isFinite(nowMs) ? nowMs : Date.now())
  db.prepare(
    'INSERT INTO channel_identity_conflicts(id, channel, sender_id, existing_person_id, requested_person_id, action, status, created_at) VALUES(?,?,?,?,?,?,?,?)',
  ).run(id, channel, senderId, existingPersonId, requestedPersonId, 'bind', 'open', now)
  return {
    id,
    channel,
    senderId,
    existingPersonId,
    requestedPersonId,
    action: 'bind',
    status: 'open',
    resolution: null,
    createdAt: now,
    resolvedAt: null,
    duplicate: false,
  }
}

/**
 * 显式绑定 sender → personId。
 *
 * @param {object} db
 * @param {{
 *   personId?:string,
 *   channel?:string,
 *   senderId?:string,
 *   senderName?:string,
 *   source?:string,
 *   reassign?:boolean,
 *   nowMs?:number,
 * }} args
 */
export function bindChannelIdentity(db, { personId, channel, senderId, senderName = '', source = 'explicit', reassign = false, nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const who = String(personId ?? '').trim()
  if (!who) return { ok: false, reason: 'missing_person' }
  const norm = normalizeChannelSender({ channel, senderId, senderName })
  if (!norm.ok) return norm
  const now = nowIso(nowMs)
  try {
    ensure(db)
    const state = personState(db, who)
    if (!state.ok) {
      return {
        ok: false,
        reason: state.reason,
        personId: who,
        channel: norm.channel,
        senderId: norm.senderId,
        canonicalPersonId: state.canonicalPersonId ?? null,
      }
    }
    const cur = db.prepare('SELECT * FROM channel_identities WHERE channel = ? AND sender_id = ?').get(norm.channel, norm.senderId)
    if (!cur) {
      db.prepare(
        'INSERT INTO channel_identities(channel, sender_id, person_id, sender_name, source, created_at, updated_at) VALUES(?,?,?,?,?,?,?)',
      ).run(norm.channel, norm.senderId, who, norm.senderName || null, String(source || 'explicit'), now, now)
      return {
        ok: true,
        created: true,
        duplicate: false,
        reassigned: false,
        personId: who,
        channel: norm.channel,
        senderId: norm.senderId,
        senderName: norm.senderName,
        previousPersonId: null,
        conflict: null,
      }
    }
    if (String(cur.person_id) === who) {
      let updated = false
      if (norm.senderName && norm.senderName !== String(cur.sender_name ?? '')) {
        db.prepare('UPDATE channel_identities SET sender_name = ?, updated_at = ? WHERE channel = ? AND sender_id = ?').run(norm.senderName, now, norm.channel, norm.senderId)
        updated = true
      }
      return {
        ok: true,
        created: false,
        duplicate: true,
        reassigned: false,
        personId: who,
        channel: norm.channel,
        senderId: norm.senderId,
        senderName: norm.senderName || String(cur.sender_name ?? ''),
        previousPersonId: null,
        conflict: null,
        nameUpdated: updated,
      }
    }

    const conflict = recordConflict(db, {
      channel: norm.channel,
      senderId: norm.senderId,
      existingPersonId: String(cur.person_id),
      requestedPersonId: who,
      nowMs,
    })
    if (reassign !== true) {
      return {
        ok: false,
        reason: 'already_linked',
        personId: who,
        existingPersonId: String(cur.person_id),
        channel: norm.channel,
        senderId: norm.senderId,
        conflict,
        reassigned: false,
      }
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        'UPDATE channel_identities SET person_id = ?, sender_name = COALESCE(?, sender_name), source = ?, updated_at = ? WHERE channel = ? AND sender_id = ?',
      ).run(who, norm.senderName || null, String(source || 'explicit'), now, norm.channel, norm.senderId)
      db.prepare(
        "UPDATE channel_identity_conflicts SET status = 'resolved', resolution = 'reassigned', resolved_at = ? WHERE channel = ? AND sender_id = ? AND status = 'open'",
      ).run(now, norm.channel, norm.senderId)
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return { ok: false, reason: String(error?.message ?? error), conflict }
    }
    return {
      ok: true,
      created: false,
      duplicate: false,
      reassigned: true,
      personId: who,
      previousPersonId: String(cur.person_id),
      channel: norm.channel,
      senderId: norm.senderId,
      senderName: norm.senderName || String(cur.sender_name ?? ''),
      conflict: { ...conflict, status: 'resolved', resolution: 'reassigned', resolvedAt: now },
    }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
}

/**
 * 查询 sender 对应的 personId。
 * `personId` 是绑定值；若人物已合并，`canonicalPersonId` 给出合并后的人物。
 */
export function resolveChannelIdentity(db, { channel, senderId } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const norm = normalizeChannelSender({ channel, senderId })
  if (!norm.ok) return norm
  try {
    ensure(db)
    const row = db.prepare('SELECT * FROM channel_identities WHERE channel = ? AND sender_id = ?').get(norm.channel, norm.senderId)
    if (!row) return { ok: false, reason: 'not_linked', channel: norm.channel, senderId: norm.senderId }
    const out = mapIdentity(row)
    const state = personState(db, out.personId)
    if (!state.ok) {
      return {
        ...out,
        ok: true,
        canonicalPersonId: state.canonicalPersonId ?? null,
        merged: state.reason === 'person_merged',
        personMissing: state.reason === 'person_not_found',
      }
    }
    return { ...out, ok: true, canonicalPersonId: out.personId, merged: false, personMissing: false }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
}

/** 从归一化入站事件里取 sender（`{channel, sender:{id}}`）并查 personId。 */
export function resolveInboundIdentity(db, event = {}) {
  const channel = event?.channel ?? event?.sender?.channel
  const senderId = event?.sender?.id ?? event?.senderId
  if (!channel || !senderId) return { ok: false, reason: 'bad_event' }
  return resolveChannelIdentity(db, { channel, senderId })
}

/** 列出绑定；可按 personId / channel 过滤。返回数组（空查询返回 []）。 */
export function listChannelIdentities(db, { personId = null, channel = null, limit = 200 } = {}) {
  if (!db || typeof db.prepare !== 'function') return []
  const where = []
  const args = []
  if (personId) { where.push('person_id = ?'); args.push(String(personId)) }
  if (channel) { where.push('channel = ?'); args.push(String(channel).trim().toLowerCase()) }
  const cap = Math.max(1, Math.min(MAX_LIST, Number(limit) || 200))
  try {
    ensure(db)
    const sql = 'SELECT * FROM channel_identities' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY updated_at DESC, channel, sender_id LIMIT ?'
    return db.prepare(sql).all(...args, cap).map(mapIdentity)
  } catch {
    return []
  }
}

/** 解除一个 sender 的绑定（不删除人物）；同时关闭该 sender 的 open 冲突。 */
export function unlinkChannelIdentity(db, { channel, senderId, nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const norm = normalizeChannelSender({ channel, senderId })
  if (!norm.ok) return norm
  const now = nowIso(nowMs)
  try {
    ensure(db)
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = db.prepare('DELETE FROM channel_identities WHERE channel = ? AND sender_id = ?').run(norm.channel, norm.senderId)
      const closed = db.prepare(
        "UPDATE channel_identity_conflicts SET status = 'dismissed', resolution = 'unlinked', resolved_at = ? WHERE channel = ? AND sender_id = ? AND status = 'open'",
      ).run(now, norm.channel, norm.senderId)
      db.exec('COMMIT')
      return {
        ok: true,
        removed: Number(result?.changes ?? 0) > 0,
        conflictsClosed: Number(closed?.changes ?? 0),
        channel: norm.channel,
        senderId: norm.senderId,
      }
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return { ok: false, reason: String(error?.message ?? error) }
    }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
}

/** 列出冲突；默认只列 open。`status: null | 'all'` 表示全部。 */
export function listIdentityConflicts(db, { status = 'open', limit = 20 } = {}) {
  if (!db || typeof db.prepare !== 'function') return []
  const cap = Math.max(1, Math.min(100, Number(limit) || 20))
  try {
    ensure(db)
    if (status === null || status === 'all') {
      return db.prepare('SELECT * FROM channel_identity_conflicts ORDER BY created_at DESC LIMIT ?').all(cap).map(mapConflict)
    }
    const wanted = String(status)
    if (!CONFLICT_STATUSES.has(wanted)) return []
    return db.prepare('SELECT * FROM channel_identity_conflicts WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(wanted, cap).map(mapConflict)
  } catch {
    return []
  }
}

/**
 * 显式解决冲突。
 * - `action: 'reassign'`：把 sender 改绑到冲突请求的 personId；
 * - `action: 'dismiss' | 'keep'`：保留当前绑定，只关闭冲突。
 */
export function resolveIdentityConflict(db, { id, action = 'reassign', nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const conflictId = String(id ?? '').trim()
  if (!conflictId) return { ok: false, reason: 'missing_conflict_id' }
  const act = String(action ?? '').toLowerCase()
  if (act !== 'reassign' && act !== 'dismiss' && act !== 'keep') return { ok: false, reason: 'unsupported_action' }
  try {
    ensure(db)
    const row = db.prepare('SELECT * FROM channel_identity_conflicts WHERE id = ?').get(conflictId)
    if (!row) return { ok: false, reason: 'conflict_not_found' }
    if (String(row.status) !== 'open') return { ok: false, reason: 'conflict_not_open', status: String(row.status) }
    const now = nowIso(nowMs)

    if (act === 'dismiss' || act === 'keep') {
      db.prepare("UPDATE channel_identity_conflicts SET status = 'dismissed', resolution = 'kept_current', resolved_at = ? WHERE id = ?").run(now, conflictId)
      return { ok: true, action: 'dismiss', status: 'dismissed', conflict: mapConflict({ ...row, status: 'dismissed', resolution: 'kept_current', resolved_at: now }) }
    }

    const requestedState = personState(db, row.requested_person_id)
    if (!requestedState.ok) {
      return {
        ok: false,
        reason: requestedState.reason,
        conflict: mapConflict(row),
        canonicalPersonId: requestedState.canonicalPersonId ?? null,
      }
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      const cur = db.prepare('SELECT * FROM channel_identities WHERE channel = ? AND sender_id = ?').get(row.channel, row.sender_id)
      if (!cur) {
        db.exec('ROLLBACK')
        return { ok: false, reason: 'binding_missing', conflict: mapConflict(row) }
      }
      if (String(cur.person_id) !== String(row.existing_person_id)) {
        db.exec('ROLLBACK')
        return { ok: false, reason: 'stale_conflict', currentPersonId: String(cur.person_id), conflict: mapConflict(row) }
      }
      db.prepare('UPDATE channel_identities SET person_id = ?, source = ?, updated_at = ? WHERE channel = ? AND sender_id = ?').run(
        row.requested_person_id, 'conflict_resolution', now, row.channel, row.sender_id,
      )
      db.prepare("UPDATE channel_identity_conflicts SET status = 'resolved', resolution = 'reassigned', resolved_at = ? WHERE id = ?").run(now, conflictId)
      db.prepare(
        "UPDATE channel_identity_conflicts SET status = 'resolved', resolution = 'reassigned', resolved_at = ? WHERE channel = ? AND sender_id = ? AND status = 'open' AND requested_person_id = ?",
      ).run(now, row.channel, row.sender_id, row.requested_person_id)
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return { ok: false, reason: String(error?.message ?? error) }
    }
    return {
      ok: true,
      action: 'reassign',
      status: 'resolved',
      conflict: mapConflict({ ...row, status: 'resolved', resolution: 'reassigned', resolved_at: now }),
      personId: String(row.requested_person_id),
    }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
}

/**
 * 人物合并后搬运通道绑定：fromPersonId 的 sender 全部改指 toPersonId。
 * 只动 `channel_identities` / 冲突表，不动 `persons` 档案。
 */
export function mergeChannelIdentities(db, { fromPersonId, toPersonId, nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  const from = String(fromPersonId ?? '').trim()
  const to = String(toPersonId ?? '').trim()
  if (!from || !to) return { ok: false, reason: 'missing_person' }
  if (from === to) return { ok: false, reason: 'same_person' }
  try {
    ensure(db)
    // from 允许是已合并人物：只接受“合并到 to”这一条明确路径，避免把旧绑定搬到无关人物。
    const fromRecord = personRecord(db, from)
    if (!fromRecord.ok) return { ok: false, reason: fromRecord.reason, personId: from, canonicalPersonId: fromRecord.canonicalPersonId ?? null }
    if (fromRecord.status === 'merged' && fromRecord.canonicalPersonId !== to) {
      return { ok: false, reason: 'person_merged', personId: from, canonicalPersonId: fromRecord.canonicalPersonId ?? null }
    }
    const toState = personState(db, to)
    if (!toState.ok) return { ok: false, reason: toState.reason, personId: to, canonicalPersonId: toState.canonicalPersonId ?? null }
    const now = nowIso(nowMs)
    let moved = 0
    let duplicates = 0
    db.exec('BEGIN IMMEDIATE')
    try {
      const rows = db.prepare('SELECT * FROM channel_identities WHERE person_id = ?').all(from)
      for (const row of rows) {
        const clash = db.prepare('SELECT 1 AS x FROM channel_identities WHERE channel = ? AND sender_id = ? AND person_id = ?').get(row.channel, row.sender_id, to)
        if (clash) {
          db.prepare('DELETE FROM channel_identities WHERE channel = ? AND sender_id = ?').run(row.channel, row.sender_id)
          duplicates += 1
        } else {
          db.prepare('UPDATE channel_identities SET person_id = ?, updated_at = ? WHERE channel = ? AND sender_id = ?').run(to, now, row.channel, row.sender_id)
          moved += 1
        }
      }
      db.prepare("UPDATE channel_identity_conflicts SET requested_person_id = ? WHERE requested_person_id = ? AND status = 'open'").run(to, from)
      db.prepare("UPDATE channel_identity_conflicts SET existing_person_id = ? WHERE existing_person_id = ? AND status = 'open'").run(to, from)
      db.prepare(
        "UPDATE channel_identity_conflicts SET status = 'resolved', resolution = 'person_merged', resolved_at = ? WHERE status = 'open' AND existing_person_id = requested_person_id",
      ).run(now)
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return { ok: false, reason: String(error?.message ?? error) }
    }
    return { ok: true, fromPersonId: from, toPersonId: to, moved, duplicates }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
}

/**
 * 便捷工厂：固定 db 与时钟，适合在路由/自动回复里注入。
 * @param {{db:object, now?:() => number}} opts
 */
export function createIdentityLinker({ db, now = () => Date.now() } = {}) {
  const clock = () => {
    const ms = Number(now())
    return Number.isFinite(ms) ? ms : Date.now()
  }
  return {
    bind: (opts = {}) => bindChannelIdentity(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
    resolve: (opts = {}) => resolveChannelIdentity(db, opts),
    resolveInbound: (event) => resolveInboundIdentity(db, event),
    list: (opts = {}) => listChannelIdentities(db, opts),
    forPerson: (personId, opts = {}) => listChannelIdentities(db, { ...opts, personId }),
    unlink: (opts = {}) => unlinkChannelIdentity(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
    conflicts: (opts = {}) => listIdentityConflicts(db, opts),
    resolveConflict: (opts = {}) => resolveIdentityConflict(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
    merge: (opts = {}) => mergeChannelIdentities(db, { ...opts, nowMs: opts.nowMs ?? clock() }),
  }
}
