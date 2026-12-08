/**
 * L0 原话归档：按天追加 JSONL。
 *
 * 只追加，不改写；正文用 KEK 字段加密；L1/L2/L3 只能读它，不能反写。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { encField, decField } from '../crypto/fields.js'

function dayOf(nowMs) { return new Date(Number(nowMs) || Date.now()).toISOString().slice(0, 10) }

export function archiveDir(mind) { return path.join(String(mind?.dataDir ?? ''), 'archive') }

export function archiveFile(mind, day = dayOf()) { return path.join(archiveDir(mind), `${day}.jsonl`) }

export function appendArchive(mind, { role, text, sessionId = '', turnId = '', nowMs, channel = 'chat' } = {}) {
  try {
    const body = String(text ?? '')
    if (!body.trim()) return { ok: false, reason: 'empty' }
    const at = new Date(Number(nowMs) || Date.now()).toISOString()
    const day = dayOf(nowMs)
    const dir = archiveDir(mind)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const file = archiveFile(mind, day)
    const row = {
      id: 'arc_' + randomUUID(),
      at,
      day,
      role: role === 'assistant' ? 'assistant' : 'user',
      sessionId: String(sessionId ?? '').slice(0, 200),
      turnId: String(turnId ?? '').slice(0, 200),
      channel: String(channel ?? 'chat').slice(0, 40),
      text: encField(body, mind?.kek ?? null),
    }
    fs.appendFileSync(file, JSON.stringify(row) + '\n', { mode: 0o600 })
    return { ok: true, id: row.id, at, day, file }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function readArchiveDay(mind, day = dayOf()) {
  try {
    const file = archiveFile(mind, day)
    if (!fs.existsSync(file)) return []
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
      try {
        const row = JSON.parse(line)
        if (typeof row.text === 'string' && row.text.startsWith('enc:v1:')) row.text = decField(row.text, mind?.kek ?? null)
        return row
      } catch { return null }
    }).filter(Boolean)
  } catch { return [] }
}

export function archiveStats(mind, { days = 7 } = {}) {
  const out = []
  for (let i = 0; i < Math.max(1, Math.min(90, Number(days) || 7)); i += 1) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10)
    const rows = readArchiveDay(mind, d)
    out.push({ day: d, count: rows.length, chars: rows.reduce((n, r) => n + String(r.text ?? '').length, 0) })
  }
  return out
}

export function findArchive(mind, { sourceRef = '', quote = '', days = 30 } = {}) {
  const ref = String(sourceRef ?? '').replace(/^session:/, '')
  const q = String(quote ?? '').slice(0, 200)
  const out = []
  for (let i = 0; i < Math.max(1, Math.min(120, Number(days) || 30)); i += 1) {
    const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10)
    for (const row of readArchiveDay(mind, day)) {
      if (ref && row.sessionId === ref) out.push(row)
      else if (!ref && q && String(row.text ?? '').includes(q)) out.push(row)
    }
    if (out.length >= 50) break
  }
  return out.slice(0, 50)
}

export function listArchiveSessions(mind, { days = 14 } = {}) {
  const map = new Map()
  for (let i = 0; i < Math.max(1, Math.min(120, Number(days) || 14)); i += 1) {
    const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10)
    for (const row of readArchiveDay(mind, day)) {
      const id = String(row.sessionId ?? '')
      if (!id) continue
      const cur = map.get(id) ?? { id, count: 0, first: row.at, last: row.at, days: [] }
      cur.count += 1
      if (String(row.at) < String(cur.first)) cur.first = row.at
      if (String(row.at) > String(cur.last)) cur.last = row.at
      if (!cur.days.includes(day)) cur.days.push(day)
      map.set(id, cur)
    }
  }
  return [...map.values()].sort((a, b) => String(b.last).localeCompare(String(a.last)))
}

export function readArchiveSession(mind, sessionId, { days = 14 } = {}) {
  const id = String(sessionId ?? '')
  if (!id) return []
  const out = []
  for (let i = 0; i < Math.max(1, Math.min(120, Number(days) || 14)); i += 1) {
    const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10)
    for (const row of readArchiveDay(mind, day)) if (row.sessionId === id) out.push(row)
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)))
}
