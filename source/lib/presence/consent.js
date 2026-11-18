/**
 * 主动性同意：她主动问一次、得到答复才开启。
 *
 * 设计依据：v4.0 §7.5（默认关闭；**她主动问一句**；问句必须出现在一个用户回合里；
 * 说是 → 开；说不 → 关且不再问；不答 → 至少 7 天后可再问一次，最多问 2 次；
 * 验收：`consent_reask_violation = 0`；用户明确说停 → 立即停止并清空预约）、
 * §7.9（同意版本号 consent_epoch；撤回即递增，旧预约失效）。
 *
 * 约束：
 * - 问句只有一句，不夹带解释；被拒后**永不再问**（不做「劝」）。
 * - 状态存 `state_kv`（配置真源），不进事件流。
 */

import { PRESENCE } from '../constants.js'
import { getMeta, setMeta, withTx } from '../db/db.js'

const K = Object.freeze({
  status: 'consent_status', // none | granted | declined
  asked: 'consent_asked_count',
  lastAsked: 'consent_last_asked_at',
  epoch: 'consent_epoch',
  violations: 'consent_reask_violation',
  emergency: 'emergency_stop',
})

/** 唯一问句（不得夹带解释，§7.5） */
export const ASK_TEXT = '我可以自己找你说话吗？'

export function readConsent(db) {
  return {
    status: getMeta(db, K.status, 'none'),
    askedCount: Number(getMeta(db, K.asked, '0')),
    lastAskedAt: getMeta(db, K.lastAsked, '') || null,
    epoch: Number(getMeta(db, K.epoch, '0')),
    violations: Number(getMeta(db, K.violations, '0')),
    emergencyStop: getMeta(db, K.emergency, '0') === '1',
  }
}

/**
 * 是否该问（以及为什么）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{nowMs:number, turnKind?:'user'|'agent'|'proactive'}} opts
 * @returns {{ask:boolean, reason:string, text?:string}}
 */
export function shouldAsk(db, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now()
  const c = readConsent(db)
  if (opts.turnKind && opts.turnKind !== 'user') {
    // 只能在用户回合里问（不得在自动回合里自问自答）
    return { ask: false, reason: 'not_in_user_turn' }
  }
  if (c.emergencyStop) return { ask: false, reason: 'emergency_stop' }
  if (c.status === 'granted') return { ask: false, reason: 'already_granted' }
  if (c.status === 'declined') {
    if (c.askedCount >= PRESENCE.consentMaxAsks) return { ask: false, reason: 'declined_and_max_asked' }
    const last = c.lastAskedAt ? Date.parse(c.lastAskedAt) : 0
    if (nowMs - last < PRESENCE.consentReaskAfterMs) return { ask: false, reason: 'declined_wait_7d' }
    return { ask: true, reason: 'declined_retry_once', text: ASK_TEXT }
  }
  if (c.askedCount === 0) return { ask: true, reason: 'first_ask', text: ASK_TEXT }
  const last = c.lastAskedAt ? Date.parse(c.lastAskedAt) : 0
  if (c.askedCount < PRESENCE.consentMaxAsks && nowMs - last >= PRESENCE.consentReaskAfterMs) {
    return { ask: true, reason: 'unanswered_retry', text: ASK_TEXT }
  }
  return { ask: false, reason: 'waiting' }
}

/**
 * 记录「问了一次」。必须在真正把问句发出去之前调用，避免重复问。
 * @returns {{ok:boolean, askedCount:number, violations:number}}
 */
export function markAsked(db, opts = {}) {
  const nowIso = new Date(opts.nowMs ?? Date.now()).toISOString()
  const c = readConsent(db)
  let violations = c.violations
  // 被拒后 7 天内又问了 → 违规（验收要求 0）
  if (c.status === 'declined') {
    const last = c.lastAskedAt ? Date.parse(c.lastAskedAt) : 0
    if (opts.nowMs - last < PRESENCE.consentReaskAfterMs) violations += 1
  }
  withTx(db, () => {
    setMeta(db, K.asked, c.askedCount + 1)
    setMeta(db, K.lastAsked, nowIso)
    if (violations !== c.violations) setMeta(db, K.violations, violations)
  })
  return { ok: true, askedCount: c.askedCount + 1, violations }
}

/**
 * 记录答复。
 * @param {'granted'|'declined'} decision
 */
export function resolveConsent(db, decision, opts = {}) {
  if (!['granted', 'declined'].includes(decision)) {
    return { ok: false, reason: 'unknown_decision' }
  }
  const c = readConsent(db)
  const epoch = c.epoch + 1 // 任何变更都递增，旧预约失效（§7.9）
  withTx(db, () => {
    setMeta(db, K.status, decision)
    setMeta(db, K.epoch, epoch)
    if (decision === 'declined') setMeta(db, K.emergency, '0')
  })
  return { ok: true, status: decision, epoch }
}

/** 用户明确说停：立即停止 + 递增同意版本（旧预约全部失效） */
export function stopProactive(db, opts = {}) {
  const c = readConsent(db)
  withTx(db, () => {
    setMeta(db, K.emergency, '1')
    setMeta(db, K.status, 'declined')
    setMeta(db, K.epoch, c.epoch + 1)
  })
  return { ok: true, status: 'declined', epoch: c.epoch + 1, emergencyStop: true }
}

/** 解除紧急停止（需用户明确要求） */
export function clearEmergencyStop(db) {
  withTx(db, () => setMeta(db, K.emergency, '0'))
  return readConsent(db)
}

/** 验收用：重问违规数必须为 0 */
export function consentViolations(db) {
  return readConsent(db).violations
}
