/**
 * Mind Core 入口（最小切片）
 *
 * 授权范围：仅本文件 + scripts/mindcore-selftest.mjs + package.json 的 main / engines 字段。
 * 只提供 describe()。不含 DAL / 审计链 / 进程锁 / 幂等 / 身份 / 迁移。
 *
 * 约束（契约 §2）：静态声明；无网络/文件/时钟/环境读取；capabilities 只列已实现；
 * runtime 只回显传入值且**不与入参共享引用**；health **由 capabilities 推导**（不得硬编码）；
 * 返回值为**深冻结**。
 */

export const CORE_VERSION = '0.1.0'
export const INTERFACE_VERSION = 'mindcore/1'

/** 本切片**未实现**的能力（显式列出，测试须覆盖全部键） */
export const NOT_IMPLEMENTED = Object.freeze([
  'dal',
  'audit_chain',
  'process_lock',
  'idempotency',
  'identity',
  'migration',
  'provider',
  'dlcm',
])

const CAPABILITIES = Object.freeze({
  entry: true,
  storage: Object.freeze({ read: false, write: false, fts: false, vector: false }),
  retrieval: Object.freeze({ keyword: false, timeWindow: false, vector: false }),
  identity: Object.freeze({ persistent: false, multiAgent: false }),
  provider: Object.freeze({ ids: Object.freeze([]), extract: 'unavailable', summarize: 'unavailable', embed: 'unavailable' }),
  evaluation: Object.freeze({ threeState: 'unavailable', contradiction: 'unavailable' }),
})

/** 由 capabilities 推导健康状态（不是字面量） */
export function deriveHealth(caps) {
  const reasons = []
  if (!caps.storage.read || !caps.storage.write) reasons.push('no_storage')
  if (!caps.retrieval.keyword) reasons.push('no_retrieval')
  if (!caps.identity.persistent) reasons.push('no_identity')
  if (caps.provider.extract === 'unavailable') reasons.push('no_provider')
  if (caps.evaluation.threeState === 'unavailable') reasons.push('no_evaluation')
  const degraded = reasons.length > 0
  return {
    degraded,
    degradedReasons: Object.freeze(reasons),
    warnings: Object.freeze(['single_writer_unenforced']),
  }
}

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const k of Object.keys(o)) deepFreeze(o[k])
  }
  return o
}

/** 浅拷贝 provider 入参，避免与调用方共享引用 */
function cloneProvider(p) {
  if (!p || typeof p !== 'object') return null
  // 深拷贝：不得与调用方共享引用，也不得冻结调用方对象（MC-3）
  const json = JSON.stringify(p)
  return JSON.parse(json)
}

/**
 * 静态能力声明。
 * @param {{ runtimeInput?: { dbPath?: string|null, schemaVersion?: number|null, provider?: object|null } }} [options]
 */
export function describe(options = {}) {
  const ri = options && typeof options === 'object' ? options.runtimeInput : undefined
  const body = {
    coreVersion: CORE_VERSION,
    interfaceVersion: INTERFACE_VERSION,
    capabilities: CAPABILITIES,
    runtime: {
      dbPath: ri?.dbPath ?? null,
      schemaVersion: ri?.schemaVersion ?? null,
      provider: cloneProvider(ri?.provider),
    },
    health: deriveHealth(CAPABILITIES),
    notImplemented: NOT_IMPLEMENTED,
  }
  return deepFreeze(body)
}

export default Object.freeze({ describe, CORE_VERSION, INTERFACE_VERSION, NOT_IMPLEMENTED })
