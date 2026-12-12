/** MS-03：从现有真源投影 12 个心智状态槽；状态不是第二真源。 */
import { withTx, getMeta, setMeta } from '../db/db.js'
import { ulid } from '../util/ids.js'
import { ensurePreferenceTable } from '../self/preferences.js'
import { ensurePromisePersonColumn } from '../self/promises.js'
import { ensurePersonTraitTables } from '../self/person-traits.js'

export const SLOT_DEFS = Object.freeze({
  'character.identity': { subject: 'character', purpose: '她是谁、怎么自称' },
  'character.principles': { subject: 'character', purpose: '原则、底线、不会做的事' },
  'character.current_state': { subject: 'character', purpose: '当前情绪/精力/在意的事' },
  'user.profile': { subject: 'user', purpose: '用户基本信息' },
  'user.preferences': { subject: 'user', purpose: '喜欢/讨厌/习惯' },
  'user.current_needs': { subject: 'user', purpose: '当下可能需要什么' },
  'user.sensitivities': { subject: 'user', purpose: '雷区、不要提、边界' },
  'relationship.trust': { subject: 'relationship', purpose: '信任、距离、熟悉度' },
  'relationship.commitments': { subject: 'relationship', purpose: '承诺、约定' },
  'relationship.conflicts': { subject: 'relationship', purpose: '冲突/修复阶段' },
  'shared.open_loops': { subject: 'shared', purpose: '没聊完的事' },
  'shared.significant_events': { subject: 'shared', purpose: '共同经历、转折点' },
  'group.roles': { subject: 'group', purpose: '谁在群里是什么位置' },
  'group.shared_events': { subject: 'group', purpose: '群体共同经历' },
  'group.alliances': { subject: 'group', purpose: '结盟/对立/小圈子' },
  'group.open_loops': { subject: 'group', purpose: '群里没聊完的事' },
  'group.commitments': { subject: 'group', purpose: '群里答应过的事' },
  'group.rules': { subject: 'group', purpose: '房间/世界规则' },
})

export const SLOT_KEYS = Object.freeze(Object.keys(SLOT_DEFS))
const EPISTEMIC = new Set(['observed', 'inferred'])
const VISIBILITY = new Set(['owner', 'friend', 'group', 'public'])

function refsOf(value) {
  const arr = Array.isArray(value) ? value : String(value ?? '').split(',')
  return [...new Set(arr.map((x) => String(x ?? '').trim()).filter(Boolean))].slice(0, 20)
}

function rowOf(r) {
  if (!r) return null
  let value = null
  try { value = JSON.parse(r.value_json || 'null') } catch { value = null }
  let sourceRefs = []
  try { sourceRefs = JSON.parse(r.source_refs_json || '[]') } catch { sourceRefs = [] }
  return { id: r.id, slotKey: r.slot_key, subjectKind: r.subject_kind, subjectId: r.subject_id ?? null, value, summary: r.summary, confidence: Number(r.confidence), epistemic: r.epistemic, visibility: r.visibility, validFrom: r.valid_from ?? null, validTo: r.valid_to ?? null, status: r.status, sourceRefs, version: Number(r.version), createdAt: Number(r.created_at), updatedAt: Number(r.updated_at) }
}

export function upsertMentalState(db, { slotKey, subjectId = null, value, summary, confidence = 0.6, epistemic = 'observed', visibility = 'owner', validFrom = null, validTo = null, sourceRefs = [], nowMs } = {}) {
  const key = String(slotKey ?? '')
  const def = SLOT_DEFS[key]
  if (!def) return { ok: false, error: 'unknown_slot' }
  if (!EPISTEMIC.has(epistemic)) return { ok: false, error: 'bad_epistemic' }
  if (!VISIBILITY.has(visibility)) return { ok: false, error: 'bad_visibility' }
  if (epistemic === 'inferred' && Number(confidence) > 0.8) return { ok: false, error: 'inferred_too_confident' }
  const sources = refsOf(sourceRefs)
  if (!sources.length) return { ok: false, error: 'source_refs_required' }
  const text = String(summary ?? '').trim().slice(0, 600)
  if (!text) return { ok: false, error: 'empty_summary' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  return withTx(db, () => {
    const active = db.prepare("SELECT * FROM mental_state_slots WHERE slot_key = ? AND subject_kind = ? AND COALESCE(subject_id,'') = COALESCE(?,'') AND status = 'active' ORDER BY updated_at DESC LIMIT 1").get(key, def.subject, subjectId ?? null)
    const valueJson = JSON.stringify(value ?? null)
    if (active && active.summary === text && active.value_json === valueJson) return { ok: true, unchanged: true, item: rowOf(active) }
    const id = `ms_${ulid(now)}`
    if (active) db.prepare("UPDATE mental_state_slots SET status = 'superseded', updated_at = ? WHERE id = ?").run(now, active.id)
    db.prepare(`INSERT INTO mental_state_slots(id, slot_key, subject_kind, subject_id, value_json, summary, confidence, epistemic, visibility, valid_from, valid_to, status, source_refs_json, version, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, key, def.subject, subjectId ?? null, valueJson, text, Math.max(0, Math.min(1, Number(confidence) || 0)), epistemic, visibility,
      validFrom ?? null, validTo ?? null, 'active', JSON.stringify(sources), active ? Number(active.version) + 1 : 1, now, now,
    )
    return { ok: true, item: rowOf(db.prepare('SELECT * FROM mental_state_slots WHERE id = ?').get(id)) }
  })
}

export function listMentalStates(db, { status = 'active', subjectKind = null, subjectId = null, visibility = null, nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const where = ['status = ?']
  const args = [status]
  if (subjectKind) { where.push('subject_kind = ?'); args.push(subjectKind) }
  if (subjectId !== null) { where.push('COALESCE(subject_id,\'\') = COALESCE(?,\'\')'); args.push(subjectId) }
  if (visibility) { where.push('visibility = ?'); args.push(visibility) }
  where.push('(valid_to IS NULL OR valid_to > ?)')
  args.push(now)
  try { return db.prepare(`SELECT * FROM mental_state_slots WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT 100`).all(...args).map(rowOf) } catch { return [] }
}

function needBehavior(text) {
  const s = String(text ?? '')
  if (/累|失眠|睡不着|压力|难受|焦虑/.test(s)) return '先接住情绪，不急着给方案'
  if (/想|希望|需要/.test(s)) return '先问一句，不替对方做决定'
  return '先听，不抢着解释'
}

function trustBehavior(rows) {
  const vals = (rows ?? []).map((x) => Number(x.value)).filter((x) => Number.isFinite(x))
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0.5
  if (avg < 0.35) return { level: 'distant', text: '保持距离；不主动追问私事；先接住当下' }
  if (avg < 0.65) return { level: 'warming', text: '愿意听一部分私事；不急着给建议；称呼和距离先不变' }
  return { level: 'close', text: '愿意接住更私密的内容；可以稍微靠近；仍不替对方做决定' }
}

function sourceFrom(rows, prefix) {
  return [...new Set((rows ?? []).flatMap((r) => {
    let refs = []
    try { refs = JSON.parse(r.evidence_refs || '[]') } catch { refs = [] }
    if (!refs.length && r.id) refs = [prefix + r.id]
    return refs
  }))].slice(0, 10)
}

/** 从 persons/facts/preferences/episodes/promises/conflicts 重建投影；不写原话。 */
export function rebuildMentalStates(db, { character = null, personId = null, nowMs, reset = true } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try { ensurePreferenceTable(db) } catch { /* optional table */ }
  try { ensurePromisePersonColumn(db) } catch { /* optional table */ }
  try { ensurePersonTraitTables(db) } catch { /* optional table */ }
  const out = { ok: true, created: [], changed: [], skipped: [] }
  try {
    if (reset) db.exec('DELETE FROM mental_state_slots')
    else db.prepare("SELECT 1 FROM mental_state_slots LIMIT 1").get()
  } catch { return { ok: false, error: 'mental_state_table_missing' } }
  const add = (slotKey, subjectId, value, summary, opts = {}) => {
    const r = upsertMentalState(db, { slotKey, subjectId, value, summary, sourceRefs: opts.sourceRefs, confidence: opts.confidence ?? 0.6, epistemic: opts.epistemic ?? 'observed', visibility: opts.visibility ?? 'owner', nowMs: now })
    if (r.ok) { out.created.push(slotKey); if (!r.unchanged) out.changed.push(slotKey) } else out.skipped.push({ slotKey, reason: r.error })
  }
  const charName = String(character?.name ?? '').trim()
  if (charName) add('character.identity', null, { name: charName, oneLine: character?.oneLine ?? null }, `${charName}${character?.oneLine ? '：' + character.oneLine : ''}`, { sourceRefs: character?.sourceRefs ?? ['card:' + (character?.id ?? charName)], confidence: 0.95 })
  if (Array.isArray(character?.rules) && character.rules.length) add('character.principles', null, character.rules.slice(0, 12), character.rules.slice(0, 4).join('；'), { sourceRefs: character.sourceRefs ?? ['card:' + (character.id ?? charName)], confidence: 0.9 })
  if (character?.state) add('character.current_state', null, character.state, String(character.state.summary ?? character.state.label ?? ''), { sourceRefs: ['state:' + (character.id ?? charName)], confidence: 0.7, epistemic: 'inferred' })

  let person = null
  try { person = personId ? db.prepare('SELECT * FROM persons WHERE id = ?').get(personId) : db.prepare("SELECT * FROM persons WHERE role != 'owner' ORDER BY last_seen DESC LIMIT 1").get() } catch { person = null }
  const pid = person?.id ?? personId
  if (pid) {
    let profile = {}
    try { profile = JSON.parse(person?.profile_json || '{}') } catch { profile = {} }
    const facts = db.prepare("SELECT * FROM person_facts WHERE person_id = ? AND status IN ('current','active') LIMIT 20").all(pid)
    if (person) {
      const pSummary = Object.entries(profile).slice(0, 4).map(([k, v]) => k + '：' + v).join('；') || facts.slice(0, 3).map((f) => f.fact_key + '：' + f.value).join('；') || (person.name + '（' + (person.role ?? 'friend') + '）')
      add('user.profile', pid, Object.keys(profile).length ? profile : { name: person.name, role: person.role ?? 'friend' }, pSummary, { sourceRefs: ['person:' + pid, ...sourceFrom(facts, 'person_fact:')], confidence: 0.8 })
    }
    const prefs = db.prepare("SELECT * FROM person_preferences WHERE person_id = ? AND status = 'current' LIMIT 20").all(pid)
    if (prefs.length) add('user.preferences', pid, prefs, prefs.slice(0, 5).map((x) => (x.polarity === 'dislike' ? '不喜欢' : '喜欢') + x.item).join('；'), { sourceRefs: sourceFrom(prefs, 'preference:'), confidence: 0.75 })
    const needs = facts.filter((f) => /need|想要|希望|正在|最近/.test(String(f.fact_key + f.value)))
    if (needs.length) add('user.current_needs', pid, needs, needs.slice(0, 3).map((f) => f.value).join('；') + '；' + needBehavior(needs.map((f) => f.value).join(' ')), { sourceRefs: sourceFrom(needs, 'person_fact:'), confidence: 0.55, epistemic: 'inferred' })
    const sens = facts.filter((f) => /boundary|avoid|dislike|敏感|不要/.test(String(f.fact_key + f.value)))
    if (sens.length) add('user.sensitivities', pid, sens, sens.slice(0, 3).map((f) => f.value).join('；'), { sourceRefs: sourceFrom(sens, 'person_fact:'), confidence: 0.75 })
    const imp = db.prepare("SELECT * FROM person_impressions WHERE person_id = ? AND dim IN ('trust','closeness','familiarity') LIMIT 5").all(pid)
    if (imp.length) { const tb = trustBehavior(imp); add('relationship.trust', pid, { dims: imp, level: tb.level, behavior: tb.text }, '信任 ' + (imp.map((x) => Number(x.value)).reduce((a, b) => a + b, 0) / imp.length).toFixed(2) + '：' + tb.text, { sourceRefs: ['person_impression:' + pid], confidence: 0.7, epistemic: 'inferred' }) }
    const promises = db.prepare("SELECT * FROM promises WHERE person_id = ? AND state = 'open' LIMIT 10").all(pid)
    if (promises.length) add('relationship.commitments', pid, promises, promises.slice(0, 3).map((x) => x.text).join('；'), { sourceRefs: promises.map((x) => 'promise:' + x.id), confidence: 0.85 })
    const conflicts = db.prepare("SELECT * FROM person_conflicts WHERE person_id = ? AND status != 'resolved' LIMIT 10").all(pid)
    if (conflicts.length) add('relationship.conflicts', pid, conflicts, conflicts.slice(0, 3).map((x) => x.note).join('；'), { sourceRefs: conflicts.map((x) => 'conflict:' + x.id), confidence: 0.8 })
    const episodes = db.prepare('SELECT * FROM person_episodes WHERE person_id = ? ORDER BY at DESC LIMIT 10').all(pid)
    if (episodes.length) add('shared.significant_events', pid, episodes, episodes.slice(0, 3).map((x) => x.summary).join('；'), { sourceRefs: sourceFrom(episodes, 'episode:'), confidence: 0.7 })
  }
  try {
    const loops = db.prepare("SELECT * FROM meta WHERE k = 'openloops.v1'").get()
    if (loops) {
      let items = []
      try { items = JSON.parse(loops.v || '[]') } catch { items = [] }
      const open = (Array.isArray(items) ? items : []).filter((x) => x.status === 'open').slice(0, 10)
      if (open.length) add('shared.open_loops', pid ?? null, open, open.slice(0, 3).map((x) => x.topic).join('；'), { sourceRefs: open.map((x) => 'openloop:' + x.id), confidence: 0.6 })
    }
  } catch { /* open loops optional */ }
  return { ...out, created: [...new Set(out.created)], changed: [...new Set(out.changed)] }
}


/** 房间/群体状态：只从房间公开消息与显式提供的数据投影，不推断私密内容。 */
export function rebuildGroupStates(db, { room = null, roomId = '', nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const rid = String(roomId || room?.id || '')
  if (!rid) return { ok: false, error: 'missing_room' }
  const out = { ok: true, created: [], skipped: [] }
  const add = (slotKey, value, summary, sourceRefs, opts = {}) => {
    const r = upsertMentalState(db, { slotKey, subjectId: rid, value, summary, sourceRefs, confidence: opts.confidence ?? 0.7, epistemic: opts.epistemic ?? 'observed', visibility: 'group', nowMs: now })
    if (r.ok) out.created.push(slotKey); else out.skipped.push({ slotKey, reason: r.error })
  }
  const allMsgs = (room?.messages ?? []).filter((m) => m.text)
  const activity = {}
  for (const m of allMsgs) { const key = String(m.sender?.id ?? m.sender?.kind ?? 'unknown'); activity[key] = (activity[key] ?? 0) + 1 }
  if (Array.isArray(room?.participants) && room.participants.length) {
    const active = Object.entries(activity).sort((a, b) => b[1] - a[1]).slice(0, 8)
    add('group.roles', { participants: room.participants.slice(0, 20), activity }, active.length ? active.map(([id, n]) => id + ' 说 ' + n + ' 次').join('；') : room.participants.length + ' 位参与者', ['room:' + rid + '#participants', ...allMsgs.slice(-20).map((m) => 'roommsg:' + m.id)])
  }
  const privatePairs = {}
  for (const m of allMsgs.filter((x) => x.visibility === 'private_between')) {
    for (const to of m.to ?? []) { const a = String(m.sender?.id ?? '?'); const b = String(to); const k = [a, b].sort().join(' ↔ '); privatePairs[k] = (privatePairs[k] ?? 0) + 1 }
  }
  if (Object.keys(privatePairs).length) add('group.alliances', privatePairs, Object.entries(privatePairs).map(([k, n]) => k + ' 私下 ' + n + ' 条').join('；'), allMsgs.filter((m) => m.visibility === 'private_between').map((m) => 'roommsg:' + m.id))
  const msgs = (room?.messages ?? []).filter((m) => m.visibility !== 'private_between' && m.text).slice(-20)
  if (msgs.length) add('group.shared_events', msgs, msgs.slice(-3).map((m) => m.text.slice(0, 60)).join('；'), msgs.map((m) => 'roommsg:' + m.id))
  const stop = room?.stopWords ?? room?.stop_words
  if (Array.isArray(stop) && stop.length) add('group.rules', { stopWords: stop }, '停用词：' + stop.join('、'), ['room:' + rid + '#stopWords'])
  if (Array.isArray(room?.commitments) && room.commitments.length) add('group.commitments', room.commitments, room.commitments.slice(0, 3).map((x) => x.text ?? x).join('；'), room.commitments.map((x) => 'roomcommit:' + (x.id ?? x)))
  if (Array.isArray(room?.openLoops) && room.openLoops.length) add('group.open_loops', room.openLoops, room.openLoops.slice(0, 3).map((x) => x.topic ?? x).join('；'), room.openLoops.map((x) => 'roomloop:' + (x.id ?? x)))
  if (Array.isArray(room?.alliances) && room.alliances.length) add('group.alliances', room.alliances, room.alliances.slice(0, 3).map((x) => x.text ?? x).join('；'), room.alliances.map((x) => 'roomalliance:' + (x.id ?? x)))
  return out
}


export function linkMentalStates(db, { fromId, toId, relation = 'related', sourceRefs = [], nowMs } = {}) {
  const a = String(fromId ?? ''); const b = String(toId ?? '')
  if (!a || !b || a === b) return { ok: false, error: 'bad_state_pair' }
  const sources = refsOf(sourceRefs)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    db.prepare('INSERT OR IGNORE INTO mental_state_links(id, from_id, to_id, relation, evidence_refs_json, created_at) VALUES(?,?,?,?,?,?)').run('ml_' + ulid(now), a, b, String(relation), JSON.stringify(sources), now)
    return { ok: true }
  } catch (error) { return { ok: false, error: error.message } }
}

export function listMentalStateLinks(db, { id = null } = {}) {
  try { return id ? db.prepare('SELECT * FROM mental_state_links WHERE from_id = ? OR to_id = ? ORDER BY created_at DESC').all(String(id), String(id)) : db.prepare('SELECT * FROM mental_state_links ORDER BY created_at DESC LIMIT 200').all() } catch { return [] }
}

/** 合并：源状态 superseded，目标保留 active；来源 refs 并入目标。 */
export function mergeMentalStates(db, { sourceId, targetId, nowMs } = {}) {
  const sid = String(sourceId ?? ''); const tid = String(targetId ?? '')
  if (!sid || !tid || sid === tid) return { ok: false, error: 'bad_state_pair' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  return withTx(db, () => {
    const s = db.prepare('SELECT * FROM mental_state_slots WHERE id = ?').get(sid)
    const t = db.prepare('SELECT * FROM mental_state_slots WHERE id = ?').get(tid)
    if (!s || !t) return { ok: false, error: 'state_not_found' }
    let sRefs = []; let tRefs = []
    try { sRefs = JSON.parse(s.source_refs_json || '[]') } catch { sRefs = [] }
    try { tRefs = JSON.parse(t.source_refs_json || '[]') } catch { tRefs = [] }
    db.prepare("UPDATE mental_state_slots SET status = 'superseded', updated_at = ? WHERE id = ?").run(now, sid)
    db.prepare('UPDATE mental_state_slots SET source_refs_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify([...new Set([...tRefs, ...sRefs])].slice(0, 20)), now, tid)
    db.prepare('INSERT OR IGNORE INTO mental_state_links(id, from_id, to_id, relation, evidence_refs_json, created_at) VALUES(?,?,?,?,?,?)').run('ml_' + ulid(now), sid, tid, 'merged_into', JSON.stringify(sRefs), now)
    return { ok: true }
  })
}


/** 聊天空转时懒建一次；已有 active 状态不覆盖。 */
function sourceSignature(db, { character = null, personId = null } = {}) {
  const parts = [character?.id ?? '', character?.name ?? '', JSON.stringify(character?.rules ?? []), String(character?.state?.summary ?? ''), personId ?? '']
  let pid = personId
  try {
    const p = personId ? db.prepare('SELECT id FROM persons WHERE id = ?').get(personId) : db.prepare("SELECT id FROM persons WHERE role != 'owner' ORDER BY last_seen DESC LIMIT 1").get()
    pid = p?.id ?? personId
    parts.push('person:' + (pid ?? ''))
  } catch { /* ignore */ }
  const q = (table, col) => { try { const r = db.prepare('SELECT COUNT(*) AS c, COALESCE(MAX(' + col + '), \'\') AS m FROM ' + table).get(); return table + ':' + r.c + ':' + r.m } catch { return table + ':-' } }
  parts.push(q('person_facts', 'last_seen'), q('person_preferences', 'updated_at'), q('person_episodes', 'at'), q('promises', 'created_at'), q('person_conflicts', 'created_at'), q('memories', 'created_at'), q('memory_events', 'at'))
  try { const m = db.prepare("SELECT v FROM meta WHERE k = 'openloops.v1'").get(); parts.push('loops:' + String(m?.v ?? '').slice(0, 80)) } catch { /* ignore */ }
  return parts.join('|')
}

/** 增量 consolidation：源签名未变则跳过；变了只 upsert 变化的状态。 */
export function ensureMentalStates(db, { character = null, personId = null, nowMs } = {}) {
  try { ensurePreferenceTable(db) } catch { /* optional */ }
  try { ensurePromisePersonColumn(db) } catch { /* optional */ }
  try { ensurePersonTraitTables(db) } catch { /* optional */ }
  try {
    const n = Number(db.prepare("SELECT COUNT(*) AS c FROM mental_state_slots WHERE status = 'active'").get().c ?? 0)
    const sig = sourceSignature(db, { character, personId })
    const last = getMeta(db, 'mental.sourceSig', '')
    if (n > 0 && last === sig) return { ok: true, skipped: true, count: n }
    const r = rebuildMentalStates(db, { character, personId, nowMs, reset: n === 0 })
    if (r.ok) setMeta(db, 'mental.sourceSig', sig)
    return { ...r, sync: n > 0, count: n }
  } catch { return { ok: false, error: 'mental_state_table_missing' } }
}

export function getMentalState(db, id) {
  try { return rowOf(db.prepare('SELECT * FROM mental_state_slots WHERE id = ?').get(String(id))) } catch { return null }
}
