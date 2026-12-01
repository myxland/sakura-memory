/**
 * 角色日记 / 周报：把最近的事写成一小段，给她自己看，也给你看。
 * 不调用模型；只做事实统计 + 固定口吻，避免编造。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'journal.v1'

export function listJournals(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function generateJournal(db, { nowMs, days = 7 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const since = new Date(now - Math.max(1, Number(days) || 7) * 86400 * 1000).toISOString()
  let memories = 0
  let topics = []
  let people = []
  try {
    memories = Number(db.prepare('SELECT COUNT(*) AS c FROM memories WHERE created_at >= ? AND lifecycle != ?').get(since, 'deleted')?.c ?? 0)
    topics = db.prepare("SELECT gist FROM memories WHERE created_at >= ? AND gist IS NOT NULL ORDER BY created_at DESC LIMIT 3").all(since).map((r) => String(r.gist).slice(0, 24))
  } catch { memories = 0 }
  try {
    people = db.prepare('SELECT p.name FROM persons p JOIN person_memories pm ON pm.person_id = p.id GROUP BY p.id ORDER BY COUNT(*) DESC LIMIT 2').all().map((r) => String(r.name))
  } catch { people = [] }
  const bits = []
  if (memories) bits.push(`这${days}天记下了 ${memories} 件事`)
  else bits.push(`这${days}天没记什么大事`)
  if (topics.length) bits.push('常想到：' + topics.join('、'))
  if (people.length) bits.push('和 ' + people.join('、') + ' 有关')
  const text = bits.join('。') + '。'
  const entry = { id: 'jr_' + now.toString(36), at: new Date(now).toISOString(), days, text, memories }
  const all = listJournals(db)
  all.unshift(entry)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 20)))
    return { ok: true, entry }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
