/**
 * 通知中心（站内）：提醒、到期目标、到时间胶囊。
 * 只聚合；系统推送由宿主/客户端能力决定。
 */
import { dueReminders, listReminders } from './reminders.js'
import { dueCapsules } from './capsule.js'

export function listNotices(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const items = []
  const due = dueReminders(db, { nowMs: now })
  for (const r of due) items.push({ kind: r.kind === 'goal' ? '目标' : '提醒', text: r.text, at: r.dueAt ?? null, urgent: true })
  const pending = listReminders(db, { nowMs: now }).filter((x) => !x.due)
  for (const r of pending.slice(0, 5)) items.push({ kind: r.kind === 'goal' ? '目标' : '提醒', text: r.text, at: r.dueAt ?? null, urgent: false })
  for (const c of dueCapsules(db, { nowMs: now })) items.push({ kind: '胶囊', text: '有一封到时间了：' + String(c.text).slice(0, 40), at: c.openAt ?? null, urgent: true })
  const seen = new Map()
  for (const x of items) { const k = String(x.kind) + '|' + String(x.text).slice(0, 80); const prev = seen.get(k); if (!prev || (x.urgent && !prev.urgent)) seen.set(k, x) }
  const deduped = [...seen.values()]
  return { ok: true, items: deduped, due: deduped.filter((x) => x.urgent).length }
}
