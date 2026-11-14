/**
 * Mind Core 入口（1A 第一批 · S6 装配）
 *
 * 授权范围：core/mindcore/** 内的本批文件、schema D1–D4、package.json 的 main。
 * 已实现：DAL 事务（dal）、审计链（audit）、进程锁（lock）、幂等与崩溃恢复（idempotency）、
 * 身份（identity）、迁移（runtime）、记忆读写与治理（memory）、在线 Provider（provider）、CLI（cli）。
 * 未实现：DLCM、FTS/向量检索、评测。
 *
 * 约束（契约 §2）：静态声明；无网络/文件/时钟/环境读取；capabilities 只列已实现；
 * runtime 只回显传入值且**不与入参共享引用**；health **由 capabilities 推导**；返回值为**深冻结**。
 */
import * as dal from './dal.js'
import * as audit from './audit.js'
import * as lock from './lock.js'
import * as idempotency from './idempotency.js'
import * as identity from './identity.js'

export const CORE_VERSION = '0.3.0'
export const INTERFACE_VERSION = 'mindcore/1'

/** 本切片**未实现**的能力（显式列出，测试须覆盖全部键） */
export const NOT_IMPLEMENTED = Object.freeze(['dlcm'])

const CAPABILITIES = Object.freeze({
  entry: true,
  core: Object.freeze({
    dal: true,
    audit: true,
    lock: true,
    idempotency: true,
    identity: true,
    migration: true,
  }),
  storage: Object.freeze({ read: true, write: true, fts: false, vector: false }),
  retrieval: Object.freeze({ keyword: true, timeWindow: false, vector: false }),
  identity: Object.freeze({ persistent: true, multiAgent: false }),
  provider: Object.freeze({ ids: Object.freeze(['openai-compatible']), extract: 'available', summarize: 'available', embed: 'unavailable' }),
  evaluation: Object.freeze({ threeState: 'unavailable', contradiction: 'unavailable' }),
})

/** 由 capabilities 推导健康状态（不是字面量） */
export function deriveHealth(caps) {
  const reasons = []
  if (!caps.core.dal) reasons.push('no_dal')
  if (!caps.core.audit) reasons.push('no_audit')
  if (!caps.core.lock) reasons.push('no_lock')
  if (!caps.core.idempotency) reasons.push('no_idempotency')
  if (!caps.core.identity || !caps.identity.persistent) reasons.push('no_identity')
  if (!caps.core.migration) reasons.push('no_migration')
  if (!caps.storage.read || !caps.storage.write) reasons.push('no_storage')
  if (!caps.retrieval.keyword) reasons.push('no_retrieval')
  if (caps.provider.extract === 'unavailable') reasons.push('no_provider')
  if (caps.evaluation.threeState === 'unavailable') reasons.push('no_evaluation')
  return {
    degraded: reasons.length > 0,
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

/** 深拷贝入参，避免与调用方共享引用，也不冻结调用方对象 */
function cloneProvider(p) {
  if (!p || typeof p !== 'object') return null
  return JSON.parse(JSON.stringify(p))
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

/**
 * 装配第一批能力（不做隐式 IO：db 由调用方提供）。
 * @param {{ db: object }} args
 */
export function createMindCore({ db } = {}) {
  if (!db) throw new dal.DalError('E_MIND_CORE_NO_DB', 'createMindCore 需要一个已打开的数据库连接')
  return Object.freeze({
    db,
    dal: Object.freeze({ openDatabase: dal.openDatabase, withTx: dal.withTx, DalError: dal.DalError }),
    audit,
    lock,
    idempotency,
    identity,
    describe: () => describe({ runtimeInput: { dbPath: null, schemaVersion: null, provider: null } }),
  })
}

export { dal, audit, lock, idempotency, identity }

export default Object.freeze({ describe, createMindCore, deriveHealth, CORE_VERSION, INTERFACE_VERSION, NOT_IMPLEMENTED })
