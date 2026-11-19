/**
 * 提醒：把未完成承诺与到点目标整理成可推送的清单。
 * 只生成清单；系统通知由宿主/客户端执行。
 */
import { dueGoals, listGoals } from './goals.js'
import { openPromises } from './promises.js'

export function listReminders(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const out = []
  for (const p of openPromises(db, { limit: 20 })) {
    const due = p.due_at ? Date.parse(p.due_at) : NaN
    out.push({ kind: 'promise', text: String(p.text ?? '').slice(0, 120), dueAt: Number.isFinite(due) ? due : null, due: Number.isFinite(due) && due <= now })
  }
  for (const g of dueGoals(db, { nowMs: now })) out.push({ kind: 'goal', text: String(g.text).slice(0, 120), dueAt: g.dueAt ? Date.parse(g.dueAt) : null, due: true })
  return out.sort((a, b) => Number(b.due) - Number(a.due))
}

/** 只给到点的；避免每轮都提醒。 */
export function dueReminders(db, { nowMs } = {}) {
  return listReminders(db, { nowMs }).filter((x) => x.due)
}
