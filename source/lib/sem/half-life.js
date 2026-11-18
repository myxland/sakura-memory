/**
 * 半衰期取值：按记忆类型查常量，未登记类型回落 semantic 并给出告警标记。
 *
 * 设计依据：v4.0 §5.3（半衰期表；新增类型必须同时给出 H，未给则取 semantic 并诊断告警）。
 */

import { HALF_LIFE_DAYS } from '../constants.js'

/**
 * @param {string} type
 * @returns {number} 天数；Infinity 表示不衰减
 */
export function halfLifeOf(type) {
  if (type && Object.prototype.hasOwnProperty.call(HALF_LIFE_DAYS, type)) return HALF_LIFE_DAYS[type]
  return HALF_LIFE_DAYS.semantic
}

/** 是否无穷（不衰减） */
export function isNonDecaying(type) {
  return !Number.isFinite(halfLifeOf(type))
}

/** 时间常数 τ = H / ln2（§5.3.2：配置存半衰期，公式用 τ） */
export function tauOf(type) {
  const H = halfLifeOf(type)
  return Number.isFinite(H) ? H / Math.LN2 : Infinity
}
