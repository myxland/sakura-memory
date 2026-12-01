/**
 * 策略/参数版本的双记录（§13.6）。
 *
 * 规则：创建或批准策略/参数版本的动作，必须**同时**写两张表：
 *   - `policy_versions`：**内容**（取值、批准人、日期、理由、生效范围、内容哈希），不可变、内容幂等；
 *   - `audit_logs`：**流水**（谁在何时做了什么，引用 `policy_version_id`），只追加。
 *
 * 任何只有其一都视为不合规。判据：
 *   - 从审计流水能取回对应的 `policy_versions` 行与内容哈希；
 *   - 任一 `policy_versions` 至少有一条审计流水引用它。
 */

import { ulid } from '../util/ids.js'
import { sha256Hex } from '../util/hash.js'

/** 稳定序列化：键排序，避免同内容因顺序不同得到不同哈希 */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`
}

/** 内容哈希（幂等判据） */
export function contentHashOf(value) {
  return sha256Hex(stableStringify(value))
}

/**
 * 记录一个策略/参数版本（幂等）。
 *
 * @param {object} db
 * @param {{key:string, value:any, scope?:string, reason?:string, approvedBy?:string,
 *          actor?:string, nowMs?:number}} args
 * @returns {{ok:boolean, id?:string, contentHash?:string, existing?:boolean, reason?:string}}
 */
export function recordPolicyVersion(db, args = {}) {
  const key = String(args.key ?? '').trim()
  if (!key) return { ok: false, reason: 'missing_key' }
  const scope = String(args.scope ?? 'global')
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  const at = new Date(now).toISOString()
  const valueJson = stableStringify(args.value ?? null)
  const contentHash = contentHashOf(args.value ?? null)

  try {
    const latest = db
      .prepare('SELECT id, content_hash FROM policy_versions WHERE key = ? AND scope = ? ORDER BY created_at DESC LIMIT 1')
      .get(key, scope)
    if (latest && latest.content_hash === contentHash) {
      // 内容没变：不新建版本，但仍要留一条「确认过」的流水（可追溯谁在何时按的按钮）
      const auditId = `au_${ulid(now)}`
      db.prepare(
        'INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version, policy_version_id) VALUES(?,?,?,?,?,?,?,?)',
      ).run(auditId, at, String(args.actor ?? 'user').slice(0, 40), 'policy_version_confirm', key, contentHash, null, latest.id)
      return { ok: true, id: latest.id, contentHash, existing: true, auditId }
    }

    const id = `pv_${ulid(now)}`
    db.prepare(
      `INSERT INTO policy_versions(id, key, value_json, content_hash, approved_by, approved_at, reason, scope, created_at)
       VALUES(?,?,?,?,?,?,?,?,?)`,
    ).run(id, key, valueJson, contentHash, String(args.approvedBy ?? 'user').slice(0, 40), at, String(args.reason ?? '').slice(0, 200), scope, at)

    const auditId = `au_${ulid(now)}`
    db.prepare(
      'INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version, policy_version_id) VALUES(?,?,?,?,?,?,?,?)',
    ).run(auditId, at, String(args.actor ?? 'user').slice(0, 40), 'policy_version_create', key, contentHash, null, id)

    return { ok: true, id, contentHash, existing: false, auditId }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 某个 key 的最新版本 */
export function latestPolicyVersion(db, key, scope = 'global') {
  try {
    return db
      .prepare('SELECT id, key, value_json, content_hash, approved_by, approved_at, reason, scope, created_at FROM policy_versions WHERE key = ? AND scope = ? ORDER BY created_at DESC LIMIT 1')
      .get(key, scope)
  } catch {
    return null
  }
}

/**
 * 从审计流水取回对应版本（判据 1）。
 * @returns {{audit:object|null, version:object|null}}
 */
export function versionOfAudit(db, auditId) {
  try {
    const audit = db.prepare('SELECT * FROM audit_logs WHERE id = ?').get(auditId)
    if (!audit) return { audit: null, version: null }
    const version = audit.policy_version_id ? db.prepare('SELECT * FROM policy_versions WHERE id = ?').get(audit.policy_version_id) : null
    return { audit, version: version ?? null }
  } catch {
    return { audit: null, version: null }
  }
}

/** 某个版本是否至少有一条审计流水引用它（判据 2） */
export function hasAuditReference(db, versionId) {
  try {
    const row = db.prepare('SELECT COUNT(*) AS c FROM audit_logs WHERE policy_version_id = ?').get(versionId)
    return Number(row?.c ?? 0) > 0
  } catch {
    return false
  }
}
