/**
 * §12.6 #14 / R11：诊断端点实现（**注册处**）。
 * 与启动自检共用同一份清单（`SELF_CHECKS`），不得另写一份。
 */
import { SELF_CHECKS, runSelfCheck, diagBoot } from './assembly.js'
import { METRIC_TARGETS, P95_METHOD, PERF_PERCENTILE_METHOD } from './metrics.js'

export const ROUTES = Object.freeze([
  Object.freeze({ method: 'GET', path: '/api/diag/boot', handler: 'diagBoot' }),
])

/** 端点实现：只做装配，清单唯一来源是 SELF_CHECKS */
export function handleDiagBoot(payload = {}) {
  const metricsDecl = { metrics: Object.keys(METRIC_TARGETS).length, p95Method: PERF_PERCENTILE_METHOD ?? P95_METHOD.id }
  return {
    metricsDecl, status: 200, body: diagBoot(payload) }
}

export function diagRoutes(registry) {
  if (registry && typeof registry.get === 'function') {
    registry.get('/api/diag/boot', (req) => handleDiagBoot(req ?? {}))
  }
  return ROUTES
}

export { SELF_CHECKS, runSelfCheck }
