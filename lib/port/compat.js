/**
 * 附录 H.1：版本兼容矩阵。
 *
 * 设计依据：v4.0 附录 H.1（相同：读写皆可、无需迁移；旧→新：仅当该版本对**明确声明**可兼容
 * 才可读，写必须在成功迁移并校验之后；新→旧：**拒读并提示升级**，不得写）。
 *
 * 约束：
 * - 「旧→新可读」必须来自本文件的显式声明，不得靠猜测。
 * - 新→旧一律拒绝，不允许「尽力而为」的降级读。
 */

import { VERSIONS } from '../constants.js'

/** 已声明可读的版本对（旧 → 新）。未在此表内的跨版本组合一律需要先迁移。 */
export const READABLE_PAIRS = Object.freeze([
  // 例：{ kind: 'DB_SCHEMA', from: 1, to: 2, note: '仅新增可选列' }
])

export const KINDS = Object.freeze(Object.keys(VERSIONS))

function declared(kind, from, to) {
  return READABLE_PAIRS.find((p) => p.kind === kind && p.from === from && p.to === to) ?? null
}

/**
 * 判定一个 (旧, 新) 版本对。
 * @param {{kind:string, from:number, to:number}} arg
 * @returns {{
 *   kind:string, from:number, to:number,
 *   read:'ok'|'migrate-first'|'refuse',
 *   write:'ok'|'after-migration'|'refuse',
 *   migrationRequired:boolean,
 *   action:string
 * }}
 */
export function checkPair({ kind, from, to }) {
  if (!KINDS.includes(kind)) {
    return { kind, from, to, read: 'refuse', write: 'refuse', migrationRequired: false, action: `未知版本种类 ${kind}` }
  }
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
    return { kind, from, to, read: 'refuse', write: 'refuse', migrationRequired: false, action: '版本号必须是安全整数' }
  }
  if (from === to) {
    return { kind, from, to, read: 'ok', write: 'ok', migrationRequired: false, action: 'same' }
  }
  if (from > to) {
    return {
      kind,
      from,
      to,
      read: 'refuse',
      write: 'refuse',
      migrationRequired: false,
      action: `数据版本 ${from} 高于本实现支持的 ${to}：拒绝读并提示升级（不得降级运行）`,
    }
  }
  const d = declared(kind, from, to)
  if (d) {
    return {
      kind,
      from,
      to,
      read: 'ok',
      write: 'after-migration',
      migrationRequired: true,
      action: `已声明可读（${d.note ?? '兼容'}）；写必须在迁移并校验成功后`,
    }
  }
  return {
    kind,
    from,
    to,
    read: 'migrate-first',
    write: 'after-migration',
    migrationRequired: true,
    action: '未声明可兼容：必须先迁移并校验',
  }
}

/**
 * 一次性检查当前数据目录里所有种类的版本。
 * @param {{eventSchema:number, dbSchema:number, personaSchema:number, ledgerProtocol:number}} actual
 */
export function checkAll(actual = {}) {
  const map = {
    EVENT_SCHEMA_VERSION: actual.eventSchema,
    DB_SCHEMA_VERSION: actual.dbSchema,
    PERSONA_SCHEMA_VERSION: actual.personaSchema,
    LEDGER_PROTOCOL_VERSION: actual.ledgerProtocol,
  }
  const out = []
  for (const [kind, from] of Object.entries(map)) {
    if (from === undefined || from === null) continue
    out.push(checkPair({ kind, from: Number(from), to: VERSIONS[kind] }))
  }
  const blocked = out.filter((r) => r.read === 'refuse')
  return {
    ok: blocked.length === 0,
    results: out,
    blocked,
    action: blocked.length > 0 ? blocked[0].action : 'ok',
  }
}

/** 读前置断言：不通过就抛（供打开数据库/事件流时调用） */
export function assertReadable(kind, from) {
  const r = checkPair({ kind, from: Number(from), to: VERSIONS[kind] })
  if (r.read === 'refuse') {
    const error = new Error(r.action)
    error.code = 'VERSION_CONFLICT'
    throw error
  }
  return r
}
