/**
 * L3 日记投影：事件 + 感受 + 选择，全部来自已有真源，带 refs。
 * 不调用模型；只做投影，不新增独立日记事实。
 */
import { getMeta, setMeta } from '../db/db.js'
import { emotionHistory } from '../persona/state.js'
import { decField } from '../crypto/fields.js'

const KEY = 'journal.v1'

export function listJournals(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function decode(value, kek) {
  if (typeof value !== 'string') return value
  if (!value.startsWith('enc:v1:')) return value
  try { return decField(value, kek) ?? '' } catch { return '' }
}

export function generateJournal(db, { nowMs, days = 1, kek = null } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const since = new Date(now - Math.max(1, Number(days) || 1) * 86400 * 1000).toISOString()
  const events = []
  const choices = []
  const feelings = []
  try {
    const rows = db.prepare('SELECT id, gist, title, quote, source_ref, origin, created_at FROM memories WHERE created_at >= ? AND lifecycle != ? ORDER BY created_at DESC LIMIT 8').all(since, 'deleted')
    for (const r of rows) events.push({ id: r.id, at: r.created_at, text: decode(r.gist ?? r.title ?? r.quote ?? '', kek), quote: decode(r.quote ?? '', kek), ref: r.source_ref ?? null })
  } catch { /* ignore */ }
  try {
    const rows = db.prepare("SELECT id, at, kind, target, note FROM action_log WHERE at >= ? ORDER BY at DESC LIMIT 8").all(since)
    for (const r of rows) choices.push({ id: r.id, at: r.at, kind: r.kind, target: r.target, text: r.note ?? '' })
  } catch { /* ignore */ }
  try {
    for (const x of emotionHistory(db, { limit: 20 })) {
      const at = new Date(Number(x.at) || 0).toISOString()
      if (at < since) continue
      feelings.push({ at, text: x.label ?? x.name ?? x.band ?? '情绪变化' })
    }
  } catch { /* ignore */ }
  const refs = [...new Set([
    ...events.map((x) => x.ref).filter(Boolean),
    ...events.map((x) => 'memory:' + x.id),
    ...choices.map((x) => 'action:' + x.id),
  ])].slice(0, 20)
  const lines = ['# ' + new Date(now).toISOString().slice(0, 10), '']
  lines.push('## 发生了什么')
  if (events.length) for (const e of events) lines.push('- ' + (e.text || '(无摘要)') + (e.ref ? ' `' + e.ref + '`' : ''))
  else lines.push('- 这些天没有新的记忆。')
  lines.push('', '## 我做了什么')
  if (choices.length) for (const c of choices) lines.push('- ' + (c.text || c.kind) + ' `action:' + c.id + '`')
  else lines.push('- 没有记录到改动。')
  lines.push('', '## 我当时')
  if (feelings.length) for (const f of feelings) lines.push('- ' + f.text)
  else lines.push('- 没有情绪快照。')
  lines.push('', '## 门牌')
  if (refs.length) for (const r of refs) lines.push('- `' + r + '`')
  else lines.push('- 无。')
  const entry = { id: 'jr_' + now.toString(36), at: new Date(now).toISOString(), days, text: lines.join('\n'), events, choices, feelings, refs }
  const all = listJournals(db)
  all.unshift(entry)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 20)))
    return { ok: true, entry }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
