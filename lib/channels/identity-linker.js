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
 * 路由层返回约定（v42 D29 补充）：
 * - `bind` / `resolve` / `unlink` / `list` / `conflicts` / `resolveConflict` / `bindMany`
 *   都返回对象，成功与失败**同一组键**；失败统一 `ok:false` + `reason`，
 *   所以路由可以直接 `json(linker.bind(body))`，不需要判断返回是数组还是对象。
 * - `list` / `conflicts` 的条目在 `items`，`count` 是本次返回条数，`total` 是过滤后的总数。
 *
 * 本文件不发起网络请求，也不读写任何外部账号。
 */
import { ulid } from '../util/ids.js'

const CHANNEL_RE = /^[a-z][a-z0-9_-]{0,31}$/
const MAX_SENDER_CHARS = 128
const MAX_NAME_CHARS = 80
const MAX_LIST = 500
const MAX_CONFLICTS = 100
/** 单次批量绑定上限；超过直接拒绝，避免路由层一次写爆事务。 */
export const MAX_BATCH_IDENTITIES = 100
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

// ── 稳定返回结构（成功/失败同一组键）────────────────────────────

function baseBind(extra = {}) {
  return {
    ok: false,
    reason: null,
    action: 'bind',
    created: false,
    duplicate: false,
    reassigned: false,
    nameUpdated: false,
    personId: null,
    canonicalPersonId: null,
    previousPersonId: null,
    existingPersonId: null,
    channel: '',
    senderId: '',
    senderName: '',
    item: null,
    conflict: null,
    ...extra,
  }
}

function baseResolve(extra = {}) {
  return {
    ok: false,
    reason: null,
    linked: false,
    channel: '',
    senderId: '',
    senderName: '',
    personId: null,
    canonicalPersonId: null,
    merged: false,
    personMissing: false,
    item: null,
    ...extra,
  }
}

function baseList(extra = {}) {
  return {
    ok: false,
    reason: null,
    personId: null,
    channel: null,
    limit: 200,
    count: 0,
    total: 0,
    items: [],
    ...extra,
  }
}

function baseUnlink(extra = {}) {
  return {
    ok: false,
    reason: null,
    removed: false,
    conflictsClosed: 0,
    personId: null,
    channel: '',
    senderId: '',
    item: null,
    ...extra,
  }
}

function baseConflicts(extra = {}) {
  return {
    ok: false,
    reason: null,
    status: 'open',
    open: 0,
    count: 0,
    total: 0,
    limit: 20,
    items: [],
    ...extra,
  }
}

function baseConflictResolution(extra = {}) {
  return {
    ok: false,
    reason: null,
    action: 'reassign',
    status: null,
    channel: null,
    senderId: null,
    personId: null,
    conflict: null,
    ...extra,
  }
}

function baseBatch(extra = {}) {
  return {
    ok: false,
    reason: null,
    personId: null,
    canonicalPersonId: null,
    total: 0,
    bound: 0,
    created: 0,
    duplicates: 0,
    reassigned: 0,
    updated: 0,
    failed: 0,
    partial: false,
    conflicts: [],
    items: [],
    results: [],
    ...extra,
  }
}

// ── 内部查询 ──────────────────────────────────────────────────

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

function countConflicts(db, status = null) {
  if (status) {
    return Number(db.prepare('SELECT COUNT(*) AS n FROM channel_identity_conflicts WHERE status = ?').get(status)?.n ?? 0)
  }
  return Number(db.prepare('SELECT COUNT(*) AS n FROM channel_identity_conflicts').get()?.n ?? 0)
}

// ── 绑定 ──────────────────────────────────────────────────────

/**
 * 显式绑定 sender → personId。
 *
 * 返回键（成功/失败一致）：
 * `{ ok, reason, action, created, duplicate, reassigned, nameUpdated, personId,
 *    canonicalPersonId, previousPersonId, existingPersonId, channel, senderId,
 *    senderName, item, conflict }`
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
export function bindChannelIdentity(db, args = {}) {
  const { personId, channel, senderId, senderName = '', source = 'explicit', reassign = false, nowMs } = args ?? {}
  if (!db || typeof db.prepare !== 'function') return baseBind({ reason: 'missing_db' })
  const who = String(personId ?? '').trim()
  if (!who) return baseBind({ reason: 'missing_person' })
  const norm = normalizeChannelSender({ channel, senderId, senderName })
  if (!norm.ok) return baseBind({ reason: norm.reason })
  const now = nowIso(nowMs)
  const src = String(source || 'explicit')
  const ref = { channel: norm.channel, senderId: norm.senderId, senderName: norm.senderName }
  try {
    ensure(db)
    const state = personState(db, who)
    if (!state.ok) {
      return baseBind({
        reason: state.reason,
        personId: who,
        canonicalPersonId: state.canonicalPersonId ?? null,
        ...ref,
      })
    }
    const cur = db.prepare('SELECT * FROM channel_identities WHERE channel = ? AND sender_id = ?').get(norm.channel, norm.senderId)
    if (!cur) {
      db.prepare(
        'INSERT INTO channel_identities(channel, sender_id, person_id, sender_name, source, created_at, updated_at) VALUES(?,?,?,?,?,?,?)',
      ).run(norm.channel, norm.senderId, who, norm.senderName || null, src, now, now)
      return baseBind({
        ok: true,
        action: 'created',
        created: true,
        personId: who,
        canonicalPersonId: who,
        ...ref,
        item: { ...ref, personId: who, source: src, createdAt: now, updatedAt: now },
      })
    }
    if (String(cur.person_id) === who) {
      let updated = false
      if (norm.senderName && norm.senderName !== String(cur.sender_name ?? '')) {
        db.prepare('UPDATE channel_identities SET sender_name = ?, updated_at = ? WHERE channel = ? AND sender_id = ?').run(norm.senderName, now, norm.channel, norm.senderId)
        updated = true
      }
      return baseBind({
        ok: true,
        action: 'duplicate',
        duplicate: true,
        nameUpdated: updated,
        personId: who,
        canonicalPersonId: who,
        ...ref,
        senderName: norm.senderName || String(cur.sender_name ?? ''),
        item: mapIdentity({
          ...cur,
          sender_name: norm.senderName || cur.sender_name,
          updated_at: updated ? now : cur.updated_at,
        }),
      })
    }

    const conflict = recordConflict(db, {
      channel: norm.channel,
      senderId: norm.senderId,
      existingPersonId: String(cur.person_id),
      requestedPersonId: who,
      nowMs,
    })
    if (reassign !== true) {
      return baseBind({
        reason: 'already_linked',
        action: 'conflict',
        personId: who,
        canonicalPersonId: who,
        existingPersonId: String(cur.person_id),
        ...ref,
        conflict,
      })
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        'UPDATE channel_identities SET person_id = ?, sender_name = COALESCE(?, sender_name), source = ?, updated_at = ? WHERE channel = ? AND sender_id = ?',
      ).run(who, norm.senderName || null, src, now, norm.channel, norm.senderId)
      db.prepare(
        "UPDATE channel_identity_conflicts SET status = 'resolved', resolution = 'reassigned', resolved_at = ? WHERE channel = ? AND sender_id = ? AND status = 'open'",
      ).run(now, norm.channel, norm.senderId)
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return baseBind({ reason: String(error?.message ?? error), conflict })
    }
    return baseBind({
      ok: true,
      action: 'reassigned',
      reassigned: true,
      personId: who,
      canonicalPersonId: who,
      previousPersonId: String(cur.person_id),
      existingPersonId: String(cur.person_id),
      ...ref,
      senderName: norm.senderName || String(cur.sender_name ?? ''),
      item: {
        ...ref,
        senderName: norm.senderName || String(cur.sender_name ?? ''),
        personId: who,
        source: src,
        createdAt: cur.created_at,
        updatedAt: now,
      },
      conflict: { ...conflict, status: 'resolved', resolution: 'reassigned', resolvedAt: now },
    })
  } catch (error) {
    return baseBind({ reason: String(error?.message ?? error) })
  }
}

/**
 * 批量显式绑定。逐条调用 `bindChannelIdentity`，每条独立事务；整批不是原子操作。
 * `bindings` 支持 `'qq:10001'` 字符串或 `{ channel, senderId, senderName }`。
 *
 * 返回：`{ ok, reason, personId, canonicalPersonId, total, bound, created, duplicates,
 *          reassigned, updated, failed, partial, conflicts, items, results }`
 * - `ok`：全部成功才为 true；
 * - `partial`：至少一条成功且至少一条失败；
 * - `conflicts`：本次产生的 open 冲突；
 * - `items`：成功的绑定记录（按 channel+senderId 去重）；
 * - `results`：逐条结果（成功/失败同一组键）。
 *
 * @param {object} db
 * @param {{
 *   personId?:string,
 *   bindings?:Array<string|object>,
 *   items?:Array<string|object>,
 *   reassign?:boolean,
 *   source?:string,
 *   nowMs?:number,
 * }} args
 */
export function bindChannelIdentities(db, args = {}) {
  const { personId, bindings = null, items = null, reassign = false, source = 'explicit', nowMs } = args ?? {}
  const list = Array.isArray(bindings) ? bindings : (Array.isArray(items) ? items : null)
  const who = String(personId ?? '').trim()
  if (!db || typeof db.prepare !== 'function') return baseBatch({ reason: 'missing_db', personId: who || null })
  if (!who) return baseBatch({ reason: 'missing_person' })
  if (!list) return baseBatch({ reason: 'bad_bindings', personId: who })
  if (list.length === 0) return baseBatch({ reason: 'no_bindings', personId: who })
  if (list.length > MAX_BATCH_IDENTITIES) {
    return baseBatch({ reason: 'too_many_bindings', personId: who, total: list.length })
  }
  const state = personState(db, who)
  if (!state.ok) {
    return baseBatch({ reason: state.reason, personId: who, canonicalPersonId: state.canonicalPersonId ?? null, total: list.length })
  }
  const now = nowIso(nowMs)
  const results = []
  const boundItems = []
  const conflicts = []
  const seen = new Set()
  let created = 0
  let duplicates = 0
  let reassigned = 0
  let updated = 0
  let failed = 0
  for (const entry of list) {
    const ref = normalizeSenderRef(entry)
    if (!ref.ok) {
      failed += 1
      results.push({
        ok: false,
        reason: ref.reason,
        action: 'bind',
        channel: '',
        senderId: '',
        senderName: '',
        personId: who,
        conflict: null,
      })
      continue
    }
    const r = bindChannelIdentity(db, {
      personId: who,
      channel: ref.channel,
      senderId: ref.senderId,
      senderName: ref.senderName,
      source,
      reassign,
      nowMs,
    })
    if (r.ok) {
      if (r.created) created += 1
      else if (r.reassigned) reassigned += 1
      else duplicates += 1
      if (r.nameUpdated) updated += 1
      const key = r.channel + '\u0000' + r.senderId
      if (!seen.has(key)) {
        seen.add(key)
        if (r.item) boundItems.push(r.item)
      }
    } else {
      failed += 1
    }
    if (r.conflict && r.conflict.status === 'open') {
      if (!conflicts.some((x) => x.id === r.conflict.id)) conflicts.push(r.conflict)
    }
    results.push({
      ok: r.ok,
      reason: r.reason,
      action: r.action,
      channel: r.channel,
      senderId: r.senderId,
      senderName: r.senderName,
      personId: r.personId,
      conflict: r.conflict,
    })
  }
  const bound = created + duplicates + reassigned
  return baseBatch({
    ok: failed === 0,
    reason: failed === 0 ? null : (bound > 0 ? 'partial' : (results[0]?.reason ?? 'bind_failed')),
    personId: who,
    canonicalPersonId: state.id,
    total: list.length,
    bound,
    created,
    duplicates,
    reassigned,
    updated,
    failed,
    partial: bound > 0 && failed > 0,
    conflicts,
    items: boundItems,
    results,
  })
}

// ── 查询 ──────────────────────────────────────────────────────

/**
 * 查询 sender 对应的 personId。
 * `personId` 是绑定值；若人物已合并，`canonicalPersonId` 给出合并后的人物。
 * 返回键：`{ ok, reason, linked, channel, senderId, senderName, personId,
 *            canonicalPersonId, merged, personMissing, item }`
 */
export function resolveChannelIdentity(db, { channel, senderId } = {}) {
  if (!db || typeof db.prepare !== 'function') return baseResolve({ reason: 'missing_db' })
  const norm = normalizeChannelSender({ channel, senderId })
  if (!norm.ok) {
    return baseResolve({
      reason: norm.reason,
      channel: String(channel ?? '').trim().toLowerCase(),
      senderId: String(senderId ?? '').trim(),
    })
  }
  try {
    ensure(db)
    const row = db.prepare('SELECT * FROM channel_identities WHERE channel = ? AND sender_id = ?').get(norm.channel, norm.senderId)
    if (!row) return baseResolve({ reason: 'not_linked', channel: norm.channel, senderId: norm.senderId })
    const item = mapIdentity(row)
    const state = personState(db, item.personId)
    return baseResolve({
      ok: true,
      linked: true,
      channel: item.channel,
      senderId: item.senderId,
      senderName: item.senderName,
      personId: item.personId,
      canonicalPersonId: state.ok ? item.personId : (state.canonicalPersonId ?? null),
      merged: state.reason === 'person_merged',
      personMissing: state.reason === 'person_not_found',
      item,
    })
  } catch (error) {
    return baseResolve({ reason: String(error?.message ?? error) })
  }
}

/** 从归一化入站事件里取 sender（`{channel, sender:{id}}`）并查 personId。 */
export function resolveInboundIdentity(db, event = {}) {
  const channel = event?.channel ?? event?.sender?.channel
  const senderId = event?.sender?.id ?? event?.senderId
  if (!channel || !senderId) return baseResolve({ reason: 'bad_event' })
  return resolveChannelIdentity(db, { channel, senderId })
}

/**
 * 列出绑定；可按 personId / channel 过滤。
 * 返回键：`{ ok, reason, personId, channel, limit, count, total, items }`
 * 空查询/无绑定返回 `ok:true, items:[]`；非法 channel 返回 `bad_channel`。
 */
export function listChannelIdentities(db, { personId = null, channel = null, limit = 200 } = {}) {
  const cap = Math.max(1, Math.min(MAX_LIST, Number(limit) || 200))
  if (!db || typeof db.prepare !== 'function') return baseList({ reason: 'missing_db', limit: cap })
  const person = personId == null || String(personId).trim() === '' ? null : String(personId).trim()
  let ch = null
  if (channel != null && String(channel).trim() !== '') {
    ch = String(channel).trim().toLowerCase()
    if (!CHANNEL_RE.test(ch)) return baseList({ reason: 'bad_channel', channel: ch, personId: person, limit: cap })
  }
  const where = []
  const params = []
  if (person) { where.push('person_id = ?'); params.push(person) }
  if (ch) { where.push('channel = ?'); params.push(ch) }
  const sqlWhere = where.length ? ' WHERE ' + where.join(' AND ') : ''
  try {
    ensure(db)
    const total = Number(db.prepare('SELECT COUNT(*) AS n FROM channel_identities' + sqlWhere).get(...params)?.n ?? 0)
    const items = db.prepare(
      'SELECT * FROM channel_identities' + sqlWhere + ' ORDER BY updated_at DESC, channel, sender_id LIMIT ?',
    ).all(...params, cap).map(mapIdentity)
    return baseList({ ok: true, personId: person, channel: ch, limit: cap, count: items.length, total, items })
  } catch (error) {
    return baseList({ reason: String(error?.message ?? error), personId: person, channel: ch, limit: cap })
  }
}

/** 解除一个 sender 的绑定（不删除人物）；同时关闭该 sender 的 open 冲突。幂等。 */
export function unlinkChannelIdentity(db, { channel, senderId, nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return baseUnlink({ reason: 'missing_db' })
  const norm = normalizeChannelSender({ channel, senderId })
  if (!norm.ok) return baseUnlink({ reason: norm.reason })
  const now = nowIso(nowMs)
  try {
    ensure(db)
    const row = db.prepare('SELECT * FROM channel_identities WHERE channel = ? AND sender_id = ?').get(norm.channel, norm.senderId)
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = db.prepare('DELETE FROM channel_identities WHERE channel = ? AND sender_id = ?').run(norm.channel, norm.senderId)
      const closed = db.prepare(
        "UPDATE channel_identity_conflicts SET status = 'dismissed', resolution = 'unlinked', resolved_at = ? WHERE channel = ? AND sender_id = ? AND status = 'open'",
      ).run(now, norm.channel, norm.senderId)
      db.exec('COMMIT')
      return baseUnlink({
        ok: true,
        removed: Number(result?.changes ?? 0) > 0,
        conflictsClosed: Number(closed?.changes ?? 0),
        personId: row ? String(row.person_id) : null,
        channel: norm.channel,
        senderId: norm.senderId,
        item: row ? mapIdentity(row) : null,
      })
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      return baseUnlink({ reason: String(error?.message ?? error), channel: norm.channel, senderId: norm.senderId })
    }
  } catch (error) {
    return baseUnlink({ reason: String(error?.message ?? error) })
  }
}

/**
 * 列出冲突；默认只列 open。
 * 返回键：`{ ok, reason, status, open, count, total, limit, items }`
 * - `status: null | 'all'` 表示全部；
 * - `open` 是全局 open 冲突数，`total` 是当前过滤条件总数。
 */
export function listIdentityConflicts(db, { status = 'open', limit = 20 } = {}) {
  const cap = Math.max(1, Math.min(MAX_CONFLICTS, Number(limit) || 20))
  if (!db || typeof db.prepare !== 'function') return baseConflicts({ reason: 'missing_db', limit: cap })
  let filter = null
  if (status === null || String(status).trim().toLowerCase() === 'all') {
    filter = null
  } else {
    const wanted = String(status).trim().toLowerCase()
    if (!CONFLICT_STATUSES.has(wanted)) {
      return baseConflicts({ reason: 'bad_status', status: wanted || String(status), limit: cap })
    }
    filter = wanted
  }
  try {
    ensure(db)
    const rows = filter === null
      ? db.prepare('SELECT * FROM channel_identity_conflicts ORDER BY created_at DESC LIMIT ?').all(cap)
      : db.prepare('SELECT * FROM channel_identity_conflicts WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(filter, cap)
    return baseConflicts({
      ok: true,
      status: filter ?? 'all',
      open: countConflicts(db, 'open'),
      count: rows.length,
      total: countConflicts(db, filter),
      limit: cap,
      items: rows.map(mapConflict),
    })
  } catch (error) {
    return baseConflicts({ reason: String(error?.message ?? error), status: filter ?? 'all', limit: cap })
  }
}

/**
 * 显式解决冲突。
 * - `action: 'reassign'`：把 sender 改绑到冲突请求的 personId；
 * - `action: 'dismiss' | 'keep'`：保留当前绑定，只关闭冲突。
 *
 * 返回键：`{ ok, reason, action, status, channel, senderId, personId, conflict }`
 */
export function resolveIdentityConflict(db, { id, action = 'reassign', nowMs } = {}) {
  if (!db || typeof db.prepare !== 'function') return baseConflictResolution({ reason: 'missing_db' })
  const conflictId = String(id ?? '').trim()
  if (!conflictId) return baseConflictResolution({ reason: 'missing_conflict_id' })
  const act = String(action ?? '').toLowerCase()
  if (act !== 'reassign' && act !== 'dismiss' && act !== 'keep') {
    return baseConflictResolution({ reason: 'unsupported_action', action: act })
  }
  try {
    ensure(db)
    const row = db.prepare('SELECT * FROM channel_identity_conflicts WHERE id = ?').get(conflictId)
    if (!row) return baseConflictResolution({ reason: 'conflict_not_found', action: act === 'keep' ? 'dismiss' : act })
    const rowRef = {
      action: act === 'keep' ? 'dismiss' : act,
      channel: String(row.channel),
      senderId: String(row.sender_id),
    }
    if (String(row.status) !== 'open') {
      return baseConflictResolution({ ...rowRef, reason: 'conflict_not_open', status: String(row.status), conflict: mapConflict(row) })
    }
    const now = nowIso(nowMs)

    if (act === 'dismiss' || act === 'keep') {
      db.prepare("UPDATE channel_identity_conflicts SET status = 'dismissed', resolution = 'kept_current', resolved_at = ? WHERE id = ?").run(now, conflictId)
      return baseConflictResolution({
        ok: true,
        ...rowRef,
        status: 'dismissed',
        conflict: mapConflict({ ...row, status: 'dismissed', resolution: 'kept_current', resolved_at: now }),
      })
    }

    const requestedState = personState(db, row.requested_person_id)
    if (!requestedState.ok) {
      return baseConflictResolution({
        ...rowRef,
        reason: requestedState.reason,
        status: 'open',
        personId: String(row.requested_person_id),
        conflict: mapConflict(row),
      })
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      const cur = db.prepare('SELECT * FROM channel_identities WHERE channel = ? AND sender_id = ?').get(row.channel, row.sender_id)
      if (!cur) {
        db.exec('ROLLBACK')
        return baseConflictResolution({ ...rowRef, reason: 'binding_missing', status: 'open', conflict: mapConflict(row) })
      }
      if (String(cur.person_id) !== String(row.existing_person_id)) {
        db.exec('ROLLBACK')
        return baseConflictResolution({
          ...rowRef,
          reason: 'stale_conflict',
          status: 'open',
          personId: String(cur.person_id),
          conflict: mapConflict(row),
        })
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
      return baseConflictResolution({ ...rowRef, reason: String(error?.message ?? error), conflict: mapConflict(row) })
    }
    return baseConflictResolution({
      ok: true,
      ...rowRef,
      status: 'resolved',
      personId: String(row.requested_person_id),
      conflict: mapConflict({ ...row, status: 'resolved', resolution: 'reassigned', resolved_at: now }),
    })
  } catch (error) {
    return baseConflictResolution({ reason: String(error?.message ?? error) })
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
  const withClock = (opts = {}) => ({ ...opts, nowMs: opts.nowMs ?? clock() })
  return {
    bind: (opts = {}) => bindChannelIdentity(db, withClock(opts)),
    bindMany: (opts = {}) => bindChannelIdentities(db, withClock(opts)),
    bindBatch: (opts = {}) => bindChannelIdentities(db, withClock(opts)),
    resolve: (opts = {}) => resolveChannelIdentity(db, opts),
    resolveInbound: (event) => resolveInboundIdentity(db, event),
    list: (opts = {}) => listChannelIdentities(db, opts),
    forPerson: (personId, opts = {}) => listChannelIdentities(db, { ...opts, personId }),
    unlink: (opts = {}) => unlinkChannelIdentity(db, withClock(opts)),
    conflicts: (opts = {}) => listIdentityConflicts(db, opts),
    resolveConflict: (opts = {}) => resolveIdentityConflict(db, withClock(opts)),
    merge: (opts = {}) => mergeChannelIdentities(db, withClock(opts)),
  }
}
