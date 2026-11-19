/**
 * 主动一次的决定：预算 + 到点目标 + 未闭环 + 承诺。
 * 只给决定与原因；真正唤醒由宿主调度器执行。
 */
import { shouldReachOut, dueGoals, listGoals } from './goals.js'
import { listOpenLoops } from './openloops.js'
import { openPromises } from './promises.js'

export function proactiveDecision(db, { nowMs, lastContactAt = 0 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const budget = shouldReachOut(db, { nowMs: now, lastContactAt })
  if (!budget.ok) return { ok: false, reason: budget.reason, waitMs: budget.waitMs ?? 0 }
  const due = dueGoals(db, { nowMs: now })
  const loops = listOpenLoops(db).filter((x) => x.status === 'open')
  const promises = openPromises(db, { limit: 3 })
  if (!due.length && !loops.length && !promises.length) return { ok: true, reason: 'nothing', text: '' }
  const bits = []
  if (due.length) bits.push('到点的目标：' + due[0].text)
  else if (loops.length) bits.push('还没聊完：' + loops[0].topic)
  else if (promises.length) bits.push('答应过：' + promises[0].text)
  return { ok: true, reason: 'has_reason', text: bits.join('；') }
}
