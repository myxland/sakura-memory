/**
 * 自我章节：她自己的"这段时间"叙事，不和用户事实混在一起。
 */
import { ulid } from '../util/ids.js'

export function addChapter(db, { title = '这周', summary, periodStart, periodEnd, nowMs } = {}) {
  const text = String(summary ?? '').trim()
  if (!text) return { ok: false, reason: 'empty_summary' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const id = 'sc_' + ulid(at)
  try {
    db.prepare('INSERT INTO self_chapters(id, title, summary, period_start, period_end, created_at) VALUES(?,?,?,?,?,?)').run(
      id, String(title).slice(0, 60), text.slice(0, 1000), periodStart ?? null, periodEnd ?? null, new Date(at).toISOString(),
    )
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function listChapters(db, { limit = 10 } = {}) {
  try {
    return db.prepare('SELECT id, title, summary, period_start, period_end, created_at FROM self_chapters ORDER BY created_at DESC LIMIT ?').all(Math.max(1, Math.min(50, Number(limit) || 10)))
  } catch {
    return []
  }
}

/** 注入用：最近一章一句话，不写成自我介绍。 */
export function chapterBrief(db) {
  const c = listChapters(db, { limit: 1 })[0]
  return c ? '【她自己的近况】' + String(c.summary).slice(0, 160) : ''
}
