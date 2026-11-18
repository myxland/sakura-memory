/**
 * 「劲儿」：主动性的能量模型（纯函数，不落盘）。
 *
 * 设计依据：v4.0 §7.4（底噪 = 距上次行动小时数 × 系数；桌上材料 Σ 封顶 0.3；
 * 上次开口没人接 → 底噪 ×0.7，只打底噪不打材料；四条件之一为「劲儿够」= 0.8；
 * 参数进配置表，可重放）。
 *
 * 约束：纯函数；同一事件流 + 同一配置 → 同一时刻算出的值一致到小数点后 4 位。
 */

import { PRESENCE, GROWTH } from '../constants.js'
import { getParams } from '../params.js'

const STAGE_INDEX = Object.fromEntries(GROWTH.stages.map((s, i) => [s, i + 1]))

/**
 * 桌上材料的加权和（§7.4）。
 *
 * 支持两种输入形态：
 * - **计数**：`{gaps: 3, stale: 1, …}` —— 兼容旧调用；
 * - **条目**：`{gaps: [{id, at, consumed}], …}` —— 才能实现文档要求的三条规则：
 *   ① 按稳定材料 id **去重**；② 同一材料 72 小时后**权重减半**（只作用一次）；
 *   ③ **已消费/失效**材料不计入。
 *
 * 每类贡献仍按 `w[key] × min(有效件数, cap)` 计算，总和再封顶 `materialCap`(0.3)。
 *
 * @param {object} m 材料
 * @param {{nowMs?:number}} [opts]
 */
export function materialScore(m = {}, opts = {}) {
  const P = getParams().presence
  const w = P.materialWeights
  const caps = { gaps: 2, stale: 3, wish: 2, wall: 1, echo: 1, favorite: 1 }
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  const halveAfter = P.energy.materialHalveAfterMs
  let sum = 0
  const detail = {}
  for (const key of Object.keys(w)) {
    const raw = m[key]
    let units = 0
    if (Array.isArray(raw)) {
      const seen = new Set()
      let weighted = 0
      raw.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return
        if (item.consumed === true || item.invalid === true) return
        const id = item.id ?? `#${idx}`
        if (seen.has(id)) return // ① 去重
        seen.add(id)
        const at = Number(item.at)
        const halved = Number.isFinite(at) && nowMs - at > halveAfter // ② 72h 减半（只作用一次）
        weighted += halved ? 0.5 : 1
      })
      units = Math.min(weighted, caps[key] ?? 1)
    } else {
      units = Math.min(Math.max(0, Number(raw ?? 0)), caps[key] ?? 1)
    }
    const v = w[key] * units
    detail[key] = Number(v.toFixed(4))
    sum += v
  }
  return { total: Math.min(P.energy.materialCap, sum), detail }
}

/**
 * 计算能量。
 * @param {{
 *   stage?:string, nowMs:number, lastActionMs?:number|null,
 *   materials?:object, spokeCount?:number, heardCount?:number
 * }} input
 * @returns {{energy:number, ready:boolean, noise:number, damp:number, material:number, hours:number, breakdown:object}}
 */
export function computeEnergy(input = {}) {
  const e = getParams().presence.energy
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now()
  const stageIdx = STAGE_INDEX[input.stage] ?? 1
  const perHour = e.noisePerHour * (1 + e.stageStep * (stageIdx - 1))

  const last = Number.isFinite(input.lastActionMs) ? input.lastActionMs : null
  const hoursRaw = last === null ? 0 : Math.max(0, (nowMs - last) / 3_600_000)
  const noiseRaw = perHour * hoursRaw

  const spoke = Math.max(0, Number(input.spokeCount ?? 0))
  const heard = Math.max(0, Number(input.heardCount ?? 0))
  const unanswered = spoke > heard
  const damp = unanswered ? e.noResponseDamp : 1

  const material = materialScore(input.materials, { nowMs })
  const noise = Math.min(e.cap, noiseRaw * damp)
  // §7.4：两项各自封顶后相加，范围 [0, 1.2]（D-028：此前错误地把总和截到 0.9）
  const energy = noise + material.total

  return {
    energy: Number(energy.toFixed(4)),
    ready: energy >= e.threshold,
    noise: Number(noise.toFixed(4)),
    damp,
    material: Number(material.total.toFixed(4)),
    hours: Number(hoursRaw.toFixed(3)),
    breakdown: {
      perHour: Number(perHour.toFixed(4)),
      materialDetail: material.detail,
      unanswered,
      threshold: e.threshold,
      cap: e.cap,
    },
  }
}

/**
 * 上次行动时刻：从事件的 note 标记里找最近一次「她动过手」。
 * 一次都没有时**从第一条事件的时刻起算**（否则永远 0，第一动永远等不到，§7.4）。
 * @param {Array<{created_at:string, note?:string}>} events
 * @param {string} nowIso
 */
export function lastActionOf(events = [], kinds = ['drive-spend', 'proactive-turn', 'proactive-silent', 'did']) {
  let last = null
  for (const ev of events) {
    const note = String(ev.note ?? '')
    if (kinds.some((k) => note.startsWith(k))) {
      const t = Date.parse(ev.created_at)
      if (Number.isFinite(t) && (last === null || t > last)) last = t
    }
  }
  if (last !== null) return { lastActionMs: last, source: 'event' }
  const first = events.length ? Date.parse(events[0].created_at) : null
  return { lastActionMs: Number.isFinite(first) ? first : null, source: 'first-event' }
}

/**
 * 由事件流汇总「她开口 / 用户回应」的次数（用于 damp）。
 * @param {Array<{type:string, source:string}>} events
 */
export function conversationTally(events = []) {
  let spoke = 0
  let heard = 0
  for (const ev of events) {
    if (ev.source === 'agent' && ev.type === 'utterance') spoke += 1
    if (ev.source === 'user' && ev.type === 'utterance') heard += 1
  }
  return { spoke, heard }
}
