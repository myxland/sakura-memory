/**
 * 状态层（PAD+，六维 × 三层）——完整版，纯函数，确定性。
 *
 * 维度（-100..100）：pleasure 愉悦、arousal 唤醒、dominance 支配感、
 *                    curiosity 好奇、confidence 自信、connection 连接感。
 * 层：background 底色（半衰期 16h）、primary 此刻（40min）、social 关系（5h）。
 * 机制：时间衰减（各层各自半衰期）；事件推动 primary；高冲击留余震（背景 24–48h）；
 *       疤（scar）是唯一不衰减的基线位移。
 *
 * 约定：所有函数输入输出都是普通对象，不读时钟、不落盘（落盘在 api/index 里）。
 */
import { getMeta, setMeta } from '../db/db.js'

export const EMOTION_DIMS = Object.freeze(['pleasure', 'arousal', 'dominance', 'curiosity', 'confidence', 'connection'])
export const EMOTION_LAYERS = Object.freeze({ background: 16 * 3600 * 1000, primary: 40 * 60 * 1000, social: 5 * 3600 * 1000 })
export const DIM_LABEL = Object.freeze({ pleasure: '愉悦', arousal: '唤醒', dominance: '底气', curiosity: '好奇', confidence: '自信', connection: '亲近' })
export const LAYER_LABEL = Object.freeze({ background: '底色', primary: '此刻', social: '关系' })
const META_KEY = 'emotion.state.v1'

const clamp = (v) => Math.max(-100, Math.min(100, Number.isFinite(Number(v)) ? Number(v) : 0))

export function emptyState(nowMs = Date.now()) {
  const zero = Object.fromEntries(EMOTION_DIMS.map((d) => [d, 0]))
  return {
    version: 1,
    at: Number.isFinite(nowMs) ? nowMs : Date.now(),
    layers: { background: { ...zero }, primary: { ...zero }, social: { ...zero } },
    scar: { ...zero },
    aftershock: { ...zero, until: 0 },
  }
}

/** 时间衰减：每层按各自半衰期向 0 回；疤不衰减。 */
export function advance(state, nowMs) {
  const s = state && state.layers ? state : emptyState(nowMs)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const dt = Math.max(0, now - Number(s.at ?? now))
  const out = { ...s, layers: {}, at: now }
  for (const [layer, half] of Object.entries(EMOTION_LAYERS)) {
    const base = s.layers[layer] ?? {}
    out.layers[layer] = {}
    for (const d of EMOTION_DIMS) {
      const v = Number(base[d] ?? 0)
      // 先衰减，再加疤：疤是不衰减的基线位移
      out.layers[layer][d] = clamp(v * Math.pow(0.5, dt / half) + Number(s.scar?.[d] ?? 0))
    }
  }
  // 余震：背景层额外位移，按剩余时间线性退掉
  if (Number(s.aftershock?.until ?? 0) > now) {
    for (const d of EMOTION_DIMS) out.layers.background[d] = clamp(out.layers.background[d] + Number(s.aftershock[d] ?? 0))
  } else if (s.aftershock) {
    out.aftershock = { ...Object.fromEntries(EMOTION_DIMS.map((d) => [d, 0])), until: 0 }
  }
  return out
}

/**
 * 推一次事件。deltas 只进 primary；冲击大（|deltas.pleasure|≥8 或显式 impact=true）留余震。
 * @returns {{state:object, aftershock:boolean}}
 */
export function applyEvent(state, { deltas = {}, impact = false, nowMs, aftershockMs = 24 * 3600 * 1000 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const base = advance(state, now)
  const primary = { ...base.layers.primary }
  for (const d of EMOTION_DIMS) if (deltas[d] !== undefined) primary[d] = clamp(primary[d] + Number(deltas[d]))
  base.layers.primary = primary
  const high = impact || Math.abs(Number(deltas.pleasure ?? 0)) >= 8
  if (high) {
    const shock = Object.fromEntries(EMOTION_DIMS.map((d) => [d, Math.round(Number(deltas[d] ?? 0) * 0.6)]))
    base.aftershock = { ...shock, until: now + Math.max(3600 * 1000, Math.min(48 * 3600 * 1000, Number(aftershockMs) || 0)) }
  }
  return { state: base, aftershock: high }
}

/** 疤：唯一不衰减的基线位移。 */
export function addScar(state, { dim, delta, nowMs } = {}) {
  if (!EMOTION_DIMS.includes(dim)) return { ok: false, reason: 'invalid_dim' }
  const base = advance(state, nowMs)
  base.scar = { ...(base.scar ?? {}), [dim]: clamp(Number(base.scar?.[dim] ?? 0) + Number(delta ?? 0)) }
  return { ok: true, state: base }
}

/** 把数值翻成人话（进 prompt 的文本不含裸数字）。 */
export function describeLayers(state) {
  const s = state?.layers ? state : emptyState()
  const pick = (layer) => {
    const l = s.layers[layer] ?? {}
    const best = [...EMOTION_DIMS].sort((a, b) => Math.abs(Number(l[b] ?? 0)) - Math.abs(Number(l[a] ?? 0)))[0]
    const v = Number(l[best] ?? 0)
    if (Math.abs(v) < 4) return ''
    const word = v > 0 ? '高' : '低'
    return `${DIM_LABEL[best]}${word}`
  }
  const parts = []
  const bg = pick('background')
  const pr = pick('primary')
  const so = pick('social')
  if (bg) parts.push(`这段时间${bg}`)
  if (pr) parts.push(`刚才${pr}`)
  if (so) parts.push(`对你这会儿${so}`)
  return parts.join('；')
}

export function loadEmotion(db) {
  try {
    const raw = getMeta(db, META_KEY, null)
    return raw ? JSON.parse(raw) : emptyState()
  } catch {
    return emptyState()
  }
}

const HISTORY_KEY = 'emotion.state.history.v1'

export function emotionHistory(db, { limit = 20 } = {}) {
  try {
    const raw = getMeta(db, HISTORY_KEY, '[]')
    const list = JSON.parse(raw)
    return Array.isArray(list) ? list.slice(-Math.max(1, Math.min(50, Number(limit) || 20))) : []
  } catch { return [] }
}

/** 当前状态写入历史，供回滚；只保留最近 20 份，不另建状态。 */
export function rememberEmotion(db, state, { limit = 20, nowMs } = {}) {
  try {
    const list = emotionHistory(db, { limit: 50 })
    if (!state || !state.layers) return { ok: false, reason: 'bad_state' }
    const at = Number(nowMs ?? state.at ?? Date.now())
    list.push({ at, state })
    setMeta(db, HISTORY_KEY, JSON.stringify(list.slice(-Math.max(1, Math.min(50, Number(limit) || 20)))))
    return { ok: true, at }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function rollbackEmotion(db, { at } = {}) {
  const list = emotionHistory(db, { limit: 50 })
  const hit = list.find((x) => Number(x.at) === Number(at))
  if (!hit) return { ok: false, reason: 'not_found' }
  saveEmotion(db, hit.state)
  return { ok: true, state: hit.state }
}

export function saveEmotion(db, state) {
  try {
    try { const cur = loadEmotion(db); if (cur?.at && cur.at !== state?.at) rememberEmotion(db, cur, { nowMs: cur.at }) } catch { /* history is best-effort */ }
    setMeta(db, META_KEY, JSON.stringify(state))
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
