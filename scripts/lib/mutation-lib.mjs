/** judge-mutation 的判定逻辑抽成纯函数，供判据直接测行为（而不是读源码文本）。 */

/**
 * 哪些变异因"运行被截断/崩溃"而无法判断尾部判据。
 * printedCount 为 null 表示套件没打印"合计 N"行——无论是否命中 60s 超时，都是截断信号。
 */
export function computeTruncated(results = [], expectedCount = null) {
  if (!expectedCount) return []
  return results.filter((r) => r && r.injected
    && (r.printedCount === null || r.printedCount === undefined || r.printedCount < expectedCount))
}

/** 判据是否被"精确"命中：失败行必须以 ❌ <judge> 开头（防止前缀撞名，如 D2 撞 D2-1） */
export function caughtByJudge(failLines = [], judge = '') {
  if (!judge) return false
  const escaped = judge.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const exact = new RegExp(`^❌\\s*${escaped}(\\s|$)`)
  return failLines.some((l) => exact.test(String(l).trim()))
}
