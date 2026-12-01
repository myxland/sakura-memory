/** v51 身体状态最小派生层：3 个激素，只影响主动/语气，不影响事实与权限。 */
const HALF_LIFE_MS = { cortisol: 22 * 60 * 1000, serotonin: 60 * 60 * 1000, oxytocin: 30 * 60 * 1000 }
const BASE = { cortisol: 0.3, serotonin: 0.5, oxytocin: 0.4 }

const EFFECT = {
  scolded: { cortisol: 0.35, serotonin: -0.1 },
  praised: { serotonin: 0.15, oxytocin: 0.1 },
  trusted: { oxytocin: 0.2, cortisol: -0.05 },
  used_memory: { serotonin: 0.05 },
  silence: { cortisol: 0.05, oxytocin: -0.05 },
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0))

export function deriveBody(events = [], { nowMs, windowMs = 6 * 3600_000 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const state = { ...BASE }
  for (const ev of events) {
    const at = Date.parse(ev?.at ?? ev?.created_at ?? '')
    if (!Number.isFinite(at) || at > now || at < now - windowMs) continue
    const add = EFFECT[ev?.type]
    if (!add) continue
    const age = now - at
    for (const k of Object.keys(state)) {
      const decay = Math.pow(0.5, age / HALF_LIFE_MS[k])
      state[k] = clamp01(state[k] + (add[k] ?? 0) * decay)
    }
  }
  for (const k of Object.keys(state)) {
    const age = now - 0
    state[k] = clamp01(state[k])
    void age
  }
  return { ok: true, at: new Date(now).toISOString(), state, note: '派生状态，仅用于主动与语气' }
}
