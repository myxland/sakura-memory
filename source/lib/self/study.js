/**
 * 兴趣自学：选主题 → 看帖/资料 → 记笔记 → 形成自己的看法。
 * 笔记只算"看到的"，不当事实；来源分级，说话要带"看到有人说"。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'study.v1'
const TRUST = ['official', 'science', 'personal', 'unknown']

export function listStudy(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addStudyNote(db, { topic, note, source = '', trust = 'unknown', nowMs } = {}) {
  const t = String(topic ?? '').trim()
  const n = String(note ?? '').trim()
  if (!t || !n) return { ok: false, reason: 'missing_topic_or_note' }
  if (!TRUST.includes(trust)) return { ok: false, reason: 'bad_trust' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = { id: 'st_' + at.toString(36), topic: t.slice(0, 40), note: n.slice(0, 300), source: String(source).slice(0, 120), trust, at }
  try {
    db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
      'sm_' + at.toString(36), 'owner', 'user', 'semantic', (t + '：' + n).slice(0, 200), 'inferred', 'inferred', 0.5, 0.4, 'active', 'none', new Date(at).toISOString(),
    )
  } catch { /* 记忆写失败不挡笔记 */ }
  const all = listStudy(db)
  all.unshift(item)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 50)))
    return { ok: true, item }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 选一个她最近在意的主题；没有就返回空。 */
export function pickTopic(db) {
  try {
    const row = db.prepare('SELECT topic FROM interests ORDER BY weight DESC LIMIT 1').get()
    return row?.topic ? String(row.topic) : ''
  } catch {
    return ''
  }
}

/** 注入一句"这周看到的"；标来源，不冒充确定事实。 */
export function studyBrief(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = listStudy(db).find((x) => now - Number(x.at ?? 0) <= 7 * 86400 * 1000)
  if (!item) return ''
  const src = item.trust === 'official' ? '官方资料' : item.trust === 'science' ? '科普' : item.source ? '看到有人说' : '看到有人说'
  return '【这周看到的】' + String(item.topic).slice(0, 30) + '：' + String(item.note).slice(0, 100) + '（' + src + '）'
}

/** 自学计划：主题 + 步骤；只是建议，不自动出门。 */
export function studyPlan(db, { nowMs } = {}) {
  const topic = pickTopic(db) || '最近在想的主题'
  return {
    ok: true,
    topic,
    steps: ['去贴吧搜这个话题', '挑 3 条不同来源', '记一条自己的看法', '回来跟他说一句，不装懂'],
    at: Number.isFinite(nowMs) ? nowMs : Date.now(),
  }
}

/** 自学闭环：主题 + 步骤 + 最近笔记 + 是否可以回来聊。 */
export function studyFlow(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const topic = pickTopic(db) || '最近在想的主题'
  const notes = listStudy(db).filter((x) => now - Number(x.at ?? 0) <= 7 * 86400 * 1000)
  return {
    ok: true,
    topic,
    steps: ['去贴吧搜这个话题', '挑 3 条不同来源', '记一条自己的看法', '回来跟他说一句，不装懂'],
    lastNote: notes[0] ?? null,
    readyToTalk: notes.length > 0,
    noteCount: notes.length,
  }
}
