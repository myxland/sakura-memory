/**
 * v70 关系轴：亲密度 + 信任六档。
 *
 * 单一真源：关系数据（readRelations）+ 现有六维情绪状态。
 * 本文件只做投影，不落盘、不新建第二套关系状态。
 */
export const TRUST_TIERS = Object.freeze([
  { id: 'bonded', zh: '交心', min: 85 },
  { id: 'close', zh: '亲近', min: 70 },
  { id: 'normal', zh: '平常', min: 50 },
  { id: 'guarded', zh: '收着', min: 30 },
  { id: 'doubt', zh: '存疑', min: 20 },
  { id: 'distrust', zh: '不信', min: 0 },
])

export const CLOSENESS_BANDS = Object.freeze([
  { id: 'cold', zh: '冷淡', max: 30 },
  { id: 'calm', zh: '平静', max: 70 },
  { id: 'clingy', zh: '黏人', max: 100 },
])

const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) ? Number(v) : 0))

export function trustTier(score) {
  const v = clamp(score)
  return TRUST_TIERS.find((x) => v >= x.min) ?? TRUST_TIERS[TRUST_TIERS.length - 1]
}

export function closenessBand(score) {
  const v = clamp(score)
  return CLOSENESS_BANDS.find((x) => v < x.max) ?? CLOSENESS_BANDS[CLOSENESS_BANDS.length - 1]
}

function relationStrength(relations = []) {
  const list = (Array.isArray(relations) ? relations : []).filter((r) => r && typeof r === 'object')
  if (!list.length) return 0.5
  const vals = list.map((r) => Number(r.strength)).filter(Number.isFinite)
  return vals.length ? clamp(vals.reduce((a, b) => a + b, 0) / vals.length, 0, 1) : 0.5
}

function emotionConnection(emotion) {
  const p = Number(emotion?.layers?.primary?.connection ?? 0)
  const s = Number(emotion?.layers?.social?.connection ?? 0)
  return clamp((p * 0.6 + s * 0.4 + 100) / 2)
}

/**
 * @param {{relations?:Array, emotion?:object, nowMs?:number}} args
 * @returns {{score:number, band:object, closeness:number, closenessBand:object, strength:number, basis:string}}
 */
export function deriveTrust({ relations = [], emotion = null } = {}) {
  const strength = relationStrength(relations)
  const conn = emotionConnection(emotion)
  // 关系强度是主项；情绪连接只做小幅修正，避免一次心情波动改掉信任档。
  const score = Math.round(clamp(25 + strength * 70 + (conn - 50) * 0.15))
  const closeness = Math.round(clamp(strength * 70 + conn * 0.3))
  return {
    score,
    band: trustTier(score),
    closeness,
    closenessBand: closenessBand(closeness),
    strength: Number(strength.toFixed(3)),
    basis: 'relations+emotion',
  }
}

export function trustBrief(state = {}) {
  if (!state || !Number.isFinite(Number(state.score))) return ''
  const band = state.band?.zh ?? trustTier(state.score).zh
  const close = state.closenessBand?.zh ?? closenessBand(state.closeness).zh
  return `【关系】信任${band}（${Math.round(state.score)}）· 亲密度${close}`
}
