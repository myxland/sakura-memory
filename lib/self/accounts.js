/**
 * v70 关系账本：承诺账 / 边界账 / 和解账。
 *
 * 单一真源：沿用 promises / boundaries / repair 已有表与函数，不建新表。
 * 只做汇总与 prompt 短句。
 */
import { promiseSummary } from './promises.js'
import { listBoundaries } from './boundaries.js'
import { repairState } from './repair.js'

export function accountSummary(db) {
  let promises = { open: 0, kept: 0, broken: 0, dropped: 0 }
  try { promises = { ...promises, ...(promiseSummary(db) ?? {}) } } catch { /* table may be absent */ }
  let boundaries = []
  try { boundaries = listBoundaries(db) ?? [] } catch { /* ignore */ }
  let repair = null
  try { repair = repairState(db) } catch { /* ignore */ }
  return {
    promises,
    boundaries: boundaries.length,
    boundaryItems: boundaries.slice(0, 5),
    repair: repair && typeof repair === 'object' ? { stage: repair.stage ?? null, note: repair.note ?? '' } : null,
  }
}

export function accountsBrief(summary = {}) {
  const p = summary.promises ?? {}
  const bits = []
  if (Number(p.open) > 0) bits.push(`承诺未兑现 ${Number(p.open)}`)
  if (Number(p.broken) > 0) bits.push(`失信 ${Number(p.broken)}`)
  if (Number(summary.boundaries) > 0) bits.push(`边界 ${Number(summary.boundaries)}`)
  if (summary.repair?.stage) bits.push(`和解 ${String(summary.repair.stage)}`)
  return bits.length ? '【账本】' + bits.join(' · ') : ''
}
