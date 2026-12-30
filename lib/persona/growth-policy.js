/**
 * 成长策略读取（轻量模块，供 drift / autonomous / growth 共用，避免循环依赖）。
 *
 * 默认：低/中风险自动提交与自动学习关闭；对话/学习触发的微漂移默认开启，
 * 但同样受预算、版本记录与回滚约束，可在策略中关闭。
 */
import { getMeta } from '../db/db.js'

export const GROWTH_POLICY_KEY = 'growth.policy.v1'

export const GROWTH_POLICY_DEFAULTS = Object.freeze({
  autoLowRisk: false,
  autoMediumRisk: false,
  autoLearn: false,
  autoMicroDrift: true,
  autoLearnMinConfidence: 0.75,
  maxAutoPerRun: 5,
})

export function getGrowthPolicy(db) {
  let raw = {}
  try { raw = JSON.parse(getMeta(db, GROWTH_POLICY_KEY, '{}') ?? '{}') || {} } catch { raw = {} }
  const out = { ...GROWTH_POLICY_DEFAULTS }
  for (const k of ['autoLowRisk', 'autoMediumRisk', 'autoLearn']) out[k] = raw[k] === true
  out.autoMicroDrift = raw.autoMicroDrift !== false
  if (Number.isFinite(Number(raw.autoLearnMinConfidence))) out.autoLearnMinConfidence = Math.max(0, Math.min(1, Number(raw.autoLearnMinConfidence)))
  if (Number.isFinite(Number(raw.maxAutoPerRun))) out.maxAutoPerRun = Math.max(1, Math.min(50, Math.round(Number(raw.maxAutoPerRun))))
  return out
}
