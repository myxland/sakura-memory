/**
 * §5.3.1 `retention_factor`（与 `memory_strength` 分开命名的那个量）
 *
 * 文档原文：
 *   retention_factor = clamp01( memory_strength / normalize_by_type(type) )
 *   · clamp01：线性截断到 [0,1]，不做对数/幂变换（保证可复现）
 *   · normalize_by_type：默认 1.0（恒等映射）；若某类型启用归一化，必须写入参数并带 algorithmVersion
 *   · retention_factor **不得再执行一次时间衰减**（时间效应已在 memory_strength 里算过）
 *   · 召回时**读一次**，不在排序迭代里重算
 *
 * 因此本模块**只**依赖 (memory_strength, type)，任何时间字段都不得影响结果。
 */

/** 默认全部恒等（1.0）。启用非恒等时必须同步登记到参数表，否则 §5.3.1 的"可追溯"不成立。 */
export const NORMALIZE_BY_TYPE = Object.freeze({
  identity: 1, semantic: 1, social: 1, procedural: 1,
  episodic: 1, affective: 1, prospective: 1,
})

/** §5.3.1：线性截断到 [0,1]。不做对数/幂变换。 */
export function clamp01(x) {
  const n = Number(x)
  if (Number.isNaN(n)) return 0
  return Math.min(1, Math.max(0, n))
}

/** 参数形状容错：既能 (strength, type)，也能 ({memory_strength, memory_type}) 等 */
function parseArgs(a, b) {
  let strength
  let type
  if (a && typeof a === 'object') {
    strength = a.memory_strength ?? a.memoryStrength ?? a.r_strength ?? a.rStrength ?? a.strength
    type = a.memory_type ?? a.memoryType ?? a.type ?? b
  } else {
    strength = a
    type = b
  }
  if (typeof type === 'object' && type !== null) type = type.memory_type ?? type.memoryType ?? type.type
  return { strength, type: type ?? 'episodic' }
}

/**
 * §5.3.1：retention_factor = clamp01(memory_strength / normalize_by_type(type))
 * 第三个参数（若有）一律忽略——**不得**引入时间依赖。
 */
export function retentionFactor(a, b /*, ignored */) {
  const { strength, type } = parseArgs(a, b)
  const divisor = Number(NORMALIZE_BY_TYPE[type] ?? 1) || 1
  return clamp01(Number(strength) / divisor)
}

/** 供召回路径用：一次读好，避免排序迭代里重算（§5.3.1「读一次」） */
export function retentionOf(memory) {
  return retentionFactor(memory?.memory_strength ?? memory?.r_strength ?? memory?.memoryStrength ?? memory?.rStrength ?? 0,
    memory?.memory_type ?? memory?.memoryType ?? memory?.type ?? 'episodic')
}
