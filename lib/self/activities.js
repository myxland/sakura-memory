/**
 * 共同活动：一起看一部番 / 听一张专辑 / 读一本书，分几次聊，进度存下来。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'activities.v1'
const KINDS = ['anime', 'music', 'book', 'game', 'other']
const STATUS = ['planned', 'doing', 'done']

export function listActivities(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addActivity(db, { title, kind = 'other', note = '', nowMs } = {}) {
  const t = String(title ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_title' }
  if (!KINDS.includes(kind)) return { ok: false, reason: 'bad_kind' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const all = listActivities(db)
  if (all.some((x) => x.title === t && x.status !== 'done')) return { ok: true, duplicate: true, id: all.find((x) => x.title === t).id }
  const item = { id: 'act_' + at.toString(36), title: t.slice(0, 80), kind, status: 'planned', progress: 0, note: String(note).slice(0, 200), createdAt: at }
  all.unshift(item)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 30)))
    return { ok: true, id: item.id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function updateActivity(db, { id, status, progress, note, nowMs } = {}) {
  const all = listActivities(db)
  const i = all.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  const next = { ...all[i], updatedAt: Number.isFinite(nowMs) ? nowMs : Date.now() }
  if (STATUS.includes(status)) next.status = status
  if (progress !== undefined) next.progress = Math.max(0, Math.min(100, Number(progress) || 0))
  if (note !== undefined) next.note = String(note).slice(0, 200)
  all[i] = next
  try {
    setMeta(db, KEY, JSON.stringify(all))
    return { ok: true, item: next }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 注入：正在一起做的事；没有就不出现。 */
export function activityBrief(db) {
  const cur = listActivities(db).find((x) => x.status === 'doing') ?? listActivities(db).find((x) => x.status === 'planned')
  if (!cur) return ''
  const p = cur.status === 'doing' && cur.progress ? `（进度 ${cur.progress}%）` : ''
  return '【一起在做】' + String(cur.title).slice(0, 60) + p
}
