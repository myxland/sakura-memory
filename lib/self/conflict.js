/**
 * v70 冲突/里程碑：只读已有承诺、边界、和解状态，不新建冲突表。
 *
 * 触发只做“提醒语气”，不自动吵；真正的冲突开始仍走 repair.startConflict。
 */
import { openPromises } from './promises.js'
import { listBoundaries } from './boundaries.js'
import { repairState } from './repair.js'
import { stageBrief } from './relationship-stage.js'

export function conflictState(db, { nowMs = Date.now(), relations = [] } = {}) {
  let repair = null
  try { repair = repairState(db) } catch { /* ignore */ }
  let overdue = []
  try {
    overdue = openPromises(db, { limit: 20 }).filter((p) => p?.due_at && Date.parse(p.due_at) < nowMs)
  } catch { /* ignore */ }
  let boundaries = 0
  try { boundaries = (listBoundaries(db) ?? []).length } catch { /* ignore */ }
  const active = Boolean(repair?.stage && repair.stage !== 'repaired')
  const reasons = []
  if (active) reasons.push('cold')
  if (overdue.length >= 3) reasons.push('promise_overdue')
  if (boundaries >= 5) reasons.push('boundary_pressure')
  return {
    active,
    stage: repair?.stage ?? null,
    repairNote: repair?.note ?? '',
    overdue: overdue.length,
    boundaries,
    reasons,
    // 里程碑只从已有关系阶段读，不在这里造新事实。
    milestone: (stageBrief(relations).items ?? [])[0]?.stage ?? null,
  }
}

export function conflictBrief(state = {}) {
  if (!state.active && !state.reasons?.length) return ''
  const bits = []
  if (state.active) bits.push(state.stage === 'cold' ? '在冷战' : '关系没收好')
  if (state.reasons?.includes('promise_overdue')) bits.push('有承诺拖太久')
  if (state.reasons?.includes('boundary_pressure')) bits.push('边界压力高')
  return bits.length ? '【冲突】' + bits.join('；') : ''
}
