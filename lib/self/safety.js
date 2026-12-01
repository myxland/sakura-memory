/**
 * 安全与依赖：识别危机表达与过度依赖，不假装真人、不鼓励隔离。
 * 只做提示与约束，不诊断、不替代专业帮助。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'safety.v1'
const CRISIS = ['自杀', '不想活', '活不下去', '结束生命', '自残', '割腕', '跳楼', '死了算了']
const DEPEND = ['只有你懂我', '离不开你', '只信你', '没有你不行', '只要你一个']

export function assessSafety(text) {
  const s = String(text ?? '')
  const crisis = CRISIS.some((w) => s.includes(w))
  const dependency = DEPEND.some((w) => s.includes(w))
  return { crisis, dependency }
}

export function noteSafety(db, text, { nowMs } = {}) {
  const r = assessSafety(text)
  if (!r.crisis && !r.dependency) return { ok: true, ...r }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  let cur = null
  try { cur = JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { cur = null }
  const next = {
    crisisAt: r.crisis ? at : cur?.crisisAt ?? null,
    dependencyAt: r.dependency ? at : cur?.dependencyAt ?? null,
  }
  try {
    setMeta(db, KEY, JSON.stringify(next))
    return { ok: true, ...r }
  } catch (error) {
    return { ok: false, reason: error.message, ...r }
  }
}

/** 注入：危机时最高优先级；依赖时提醒别强化独占。 */
export function safetyBrief(db, { nowMs, windowMs = 24 * 3600 * 1000 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  let s = null
  try { s = JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { s = null }
  if (!s) return ''
  if (s.crisisAt && now - Number(s.crisisAt) <= windowMs) {
    return '【安全】对方可能正处在危机里：认真接住，不评判；不要假装真人；不要鼓励只依赖你；建议找现实中的可信任的人或专业帮助。'
  }
  if (s.dependencyAt && now - Number(s.dependencyAt) <= windowMs) {
    return '【安全】对方可能在过度依赖：不要强化「只有我懂你」，不要让他疏远现实的人。'
  }
  return ''
}
