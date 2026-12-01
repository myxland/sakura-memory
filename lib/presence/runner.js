/**
 * 在场运行循环：按日程把「她要不要主动开口」真正跑起来。
 *
 * 设计依据：v4.0 §7.1（日程与额度摊平）、§7.2（热窗与忙则等）、§7.4（劲儿够不够）、
 * §7.5（同意/时段/额度/空桌/紧急停止）、§7.9（intent→did 两阶段；`unknown_delivery`
 * 不重发、不重复入队、不重复写载荷；旧 epoch 不得交接）、§3.4（18 步中的写入口）。
 *
 * 约束：
 * - **纯逻辑 + 注入 IO**：时钟、模型、投递通道、元数据读写全部由外部注入，
 *   因此可以确定性验收（固定 now、假模型、假通道）。
 * - 不内置任何模型；没有 `model.compose` 就不开口（记 `proactive-silent:no_model`）。
 * - 投递结果不确定时**只标记**，不重发：同一 intent 的文本哈希进 meta，重试直接跳过。
 * - 用户回合刚结束（热窗内）绝不打扰。
 */

import { PRESENCE } from '../constants.js'
import { getParams } from '../params.js'

/** 有效在场参数（参数层可覆盖，见 lib/params.js） */
const presenceParams = () => getParams().presence
import { planDay, canWake, effectiveQuota } from './schedule.js'
import { computeEnergy } from './energy.js'
import { localDate } from '../util/time.js'
import { canonicalHash } from '../util/hash.js'
import { ulid } from '../util/ids.js'

const K = Object.freeze({
  turnsPrefix: 'presence.turns.',
  silentPrefix: 'presence.silent.',
  lastWake: 'presence.last_wake_ms',
  lastIntent: 'presence.last_intent',
  deliveredPrefix: 'presence.delivered.',
  consecutiveSilent: 'presence.consecutive_silent',
  dailyQuota: 'presence.daily_quota',
})

/**
 * 创建运行器。
 * @param {{
 *   io: {
 *     getMeta:(k:string, d?:any)=>any, setMeta:(k:string,v:string)=>void,
 *     appendSilent:(reason:string, atMs:number)=>void,
 *     captureUtterance:(text:string, atMs:number, note:string)=>{ok:boolean,eventId?:string,error?:string},
 *     lastTurnAt:()=>number|null, materials:()=>object, stage:()=>string,
 *     consent:()=>({status:string, emergencyStop:boolean, epoch:number}),
 *     notes?:()=>Array<{display:string}>, appointmentsDue?:(nowMs:number)=>Array<object>
 *   },
 *   config: {tz?:string, window?:[number,number], dailyQuota?:number, minGapMs?:number,
 *            model?:{compose:(ctx:object)=>string|Promise<string>},
 *            deliver?:(msg:{text:string,intentId:string})=>Promise<{delivered:boolean, reason?:string}>|{delivered:boolean, reason?:string},
 *            intervalMs?:number, now?:()=>number}
 * }} args
 */
export function createPresenceRunner(args) {
  const io = args.io
  const cfg = args.config ?? {}
  const tz = cfg.tz ?? 'Asia/Hong_Kong'
  const now = cfg.now ?? (() => Date.now())
  const intervalMs = Math.max(1000, cfg.intervalMs ?? 60_000)
  let timer = null
  let ticking = false

  const meta = (k, d) => io.getMeta(k, d)
  const num = (k, d) => Number(meta(k, d) ?? d)

  function quotaOf(consecutiveSilent) {
    return effectiveQuota({
      consecutiveSilent,
      dailyQuota: cfg.dailyQuota ?? num(K.dailyQuota, presenceParams().dailyDefault),
    })
  }

  /**
   * 走一拍。
   * @returns {Promise<{action:'skip'|'silent'|'wake', reasons:string[], energy?:number, text?:string, delivery?:string}>}
   */
  async function tick(input) {
    const nowMs = typeof input === 'number' ? input : (input?.nowMs ?? now())
    const forcedIntent = typeof input === 'object' && input ? input.intentId : undefined
    if (ticking) return { action: 'skip', reasons: ['tick_in_progress'] }
    ticking = true
    try {
      const consent = io.consent()
      const consentBefore = consent
      if (consent.emergencyStop) return skip(['emergency_stop'])
      if (consent.status !== 'granted') return skip([`consent_${consent.status}`])

      // 同 intent 重试：已投递过就直接跳过，绝不重发（§16.5-9b 的语义延伸）
      if (forcedIntent) {
        const prev = meta(`${K.deliveredPrefix}${forcedIntent}`)
        if (prev) return skip(['already_delivered'])
      }

      const local = localDate(nowMs, tz)
      const turnsToday = num(`${K.turnsPrefix}${local}`, 0)
      const consecutiveSilent = num(K.consecutiveSilent, 0)
      const quota = quotaOf(consecutiveSilent)
      if (quota.paused) return skip(['silent_pause'])

      const lastWakeMs = num(K.lastWake, 0) || null
      const lastTurnAt = io.lastTurnAt()
      const materials = io.materials() ?? {}
      const materialScore = Object.values(materials).reduce((n, v) => n + (Number(v) || 0), 0)

      const gate = canWake({
        nowMs,
        tz,
        window: cfg.window ?? presenceParams().wakeWindow,
        dailyQuota: quota.quota,
        turnsToday,
        silentToday: num(`${K.silentPrefix}${local}`, 0),
        lastWakeMs,
        lastTurnAt,
        minGapMs: cfg.minGapMs ?? presenceParams().minGapMs,
        consent: consent.status,
        emergencyStop: consent.emergencyStop,
        materials: materialScore,
      })
      if (!gate.ok) {
        // §7.9-2：预约到点但约束不满足 → 记 appointment_skipped（带原因），不静默丢
        try {
          const due = io.appointmentsDue ? io.appointmentsDue(nowMs) : []
          const reason = (gate.reasons && gate.reasons[0]) || 'unknown'
          for (const ap of due ?? []) io.skipAppointment?.(ap.id, reason, nowMs)
        } catch {
          /* 预约跳过记录失败不影响主流程 */
        }
        io.recordSkip?.(String((gate.reasons && gate.reasons[0]) || 'unknown'), local, nowMs)
        return skip(gate.reasons)
      }

      // 劲儿：够不够是独立条件（§7.4）
      // 底噪需要「上一次行动」作锚；没有历史时按 §7.4 取**第一条事件**的时刻，
      // 若连事件都没有（全新安装）则取安装时刻，否则底噪永远为 0、第一动永远等不到。
      const anchorMs = cfg.anchorMs ?? (io.anchorAt ? io.anchorAt() : null)
      const energy = computeEnergy({
        stage: io.stage(),
        nowMs,
        lastActionMs: Math.max(lastWakeMs ?? 0, lastTurnAt ?? 0) || anchorMs || null,
        materials,
      })
      if (!energy.ready) return skip([`energy_low:${energy.energy}`], energy)

      // 没有模型就没有话（不伪造）
      if (!cfg.model || typeof cfg.model.compose !== 'function') {
        recordSilent('no_model', local, nowMs)
        return { action: 'silent', reasons: ['no_model'], energy: energy.energy }
      }

      const intentId = forcedIntent ?? ulid(nowMs)
      const ctx = {
        nowMs,
        localDate: local,
        notes: io.notes ? io.notes() : [],
        appointments: io.appointmentsDue ? io.appointmentsDue(nowMs) : [],
        energy: energy.energy,
      }
      let text
      try {
        text = await cfg.model.compose(ctx)
      } catch (error) {
        recordSilent(`model_failed:${error.message}`.slice(0, 120), local, nowMs)
        return { action: 'silent', reasons: ['model_failed'], energy: energy.energy }
      }
      if (typeof text !== 'string' || text.trim() === '') {
        recordSilent('empty_composition', local, nowMs)
        return { action: 'silent', reasons: ['empty_composition'], energy: energy.energy }
      }

      // 同一 intent 的文本只投递一次（重试直接跳过，不重发）
      const textHash = canonicalHash({ intentId, text })
      if (meta(`${K.deliveredPrefix}${intentId}`) === textHash) {
        return skip(['already_delivered'], energy)
      }
      io.setMeta(K.lastIntent, JSON.stringify({ intentId, textHash, at: nowMs }))

      if (!cfg.deliver) {
        recordSilent('no_delivery_channel', local, nowMs)
        return { action: 'silent', reasons: ['no_delivery_channel'], energy: energy.energy }
      }

      // §7.9：发送前按日/周原子预留额度；预留不到就不发，并记跳过原因
      let reservation = null
      if (io.reserveSend) {
        const res = io.reserveSend({
          localDay: local,
          dailyLimit: quota.quota,
          weeklyLimit: presenceParams().weeklyDefault,
          intentId,
        })
        if (!res || res.ok !== true) {
          io.recordSkip?.(String(res?.reason ?? 'daily_quota'), local, nowMs)
          recordSilent(`quota_reserve_failed:${res?.reason ?? 'unknown'}`.slice(0, 120), local, nowMs)
          return { action: 'skip', reasons: [String(res?.reason ?? 'daily_quota')], energy: energy.energy }
        }
        reservation = res.token
      }

      io.audit?.('proactive_inflight:start', intentId, nowMs)
      let delivery
      try {
        const out = await cfg.deliver({ text, intentId })
        delivery = out && typeof out === 'object' ? out : { delivered: Boolean(out) }
      } catch (error) {
        delivery = { delivered: false, reason: `deliver_error:${error.message}`.slice(0, 120) }
      }

      if (!delivery.delivered) {
        // 明确「根本没发出去」才可释放额度；其余一律保守占额（§7.9）
        if (delivery.definitelyNotSent === true && reservation) {
          io.releaseSend?.(reservation)
          io.audit?.('proactive_inflight:not_sent', intentId, nowMs)
        } else {
          io.audit?.('proactive_inflight:unknown', intentId, nowMs)
        }
        // 结果不确定：标记 unknown_delivery，不重发、不计入完成
        io.setMeta(`${K.deliveredPrefix}${intentId}`, textHash)
        recordSilent(`unknown_delivery:${delivery.reason ?? 'unspecified'}`.slice(0, 140), local, nowMs)
        io.setMeta(K.lastWake, String(nowMs))
        io.setMeta(K.consecutiveSilent, String(consecutiveSilent + 1))
        return { action: 'silent', reasons: ['unknown_delivery'], energy: energy.energy, text, delivery: 'unknown_delivery' }
      }

      // 交付成功：写世界模型（她自己说过的话），再记账
      const cap = io.captureUtterance(text, nowMs, 'proactive-turn')
      if (!cap.ok) {
        recordSilent(`capture_failed:${cap.error}`.slice(0, 140), local, nowMs)
        return { action: 'silent', reasons: ['capture_failed'], energy: energy.energy, text }
      }
      io.audit?.('proactive_inflight:done', intentId, nowMs)
      // §7.9-5：发送后立即再查一次同意；期间撤回 → 在途消息无法召回（必须明示）+ 清空队列 + 审计
      let inflightRevoked = false
      try {
        const after = io.consent?.()
        const changed = after && (after.status !== 'granted' || (consentBefore && after.epoch !== consentBefore.epoch))
        if (changed) {
          inflightRevoked = true
          io.audit?.('consent_revoked_inflight', intentId, nowMs)
          io.clearAppointments?.()
        }
      } catch {
        /* 复查失败按已同意处理，不影响记账 */
      }
      if (reservation) io.commitSend?.(reservation)
      io.setMeta(`${K.deliveredPrefix}${intentId}`, textHash)
      io.setMeta(K.lastWake, String(nowMs))
      io.setMeta(`${K.turnsPrefix}${local}`, String(turnsToday + 1))
      io.setMeta(K.consecutiveSilent, '0')
      return { action: 'wake', reasons: [], energy: energy.energy, text, delivery: inflightRevoked ? 'delivered_inflight_revoked' : 'delivered', inflightRevoked, eventId: cap.eventId }

      function skip(rs, e) {
        return { action: 'skip', reasons: rs, energy: e?.energy }
      }

      function recordSilent(reason, day, atMs) {
        try {
          io.appendSilent(reason, atMs)
        } catch {
          /* 记录失败不阻断判定 */
        }
        io.setMeta(`${K.silentPrefix}${day}`, String(num(`${K.silentPrefix}${day}`, 0) + 1))
      }
    } finally {
      ticking = false
    }
  }

  /** 当天的唤醒计划（供诊断/观测台；不参与 tick 判定） */
  function planFor(nowMs = now(), quotaOverride) {
    const consecutiveSilent = num(K.consecutiveSilent, 0)
    const quota = quotaOf(consecutiveSilent)
    const day = localDate(nowMs, tz)
    return {
      day,
      quota: quotaOverride ?? quota.quota,
      paused: quota.paused,
      note: quota.note,
      ...planDay({
        date: day,
        window: cfg.window ?? presenceParams().wakeWindow,
        quota: quotaOverride ?? quota.quota,
        tz,
        lastWakeMs: num(K.lastWake, 0) || null,
        minGapMs: cfg.minGapMs ?? presenceParams().minGapMs,
      }),
    }
  }

  return {
    tick,
    planFor,
    intervalMs,
    start() {
      if (timer) return { ok: true, already: true }
      timer = setInterval(() => {
        tick().catch(() => {})
      }, intervalMs)
      if (typeof timer.unref === 'function') timer.unref()
      return { ok: true, intervalMs }
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = null
      return { ok: true }
    },
    get running() {
      return Boolean(timer)
    },
  }
}

export const __internals = { K }
