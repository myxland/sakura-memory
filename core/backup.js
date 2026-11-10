/**
 * 备份保留期与"墓碑重放"（A-10 加严部分）。
 *
 * 设计要点（A-10 裁决 + §10.4 删除七步）：
 *   1. **备份保留期**：30 天。超期备份**不得**用于恢复（否则"删除"可被一份旧备份整体撤销）；
 *   2. **墓碑重放**：恢复前把备份里每个 id 过一遍墓碑（`deletion_jobs` + `audit_logs('memory_deleted')` 两源）；
 *      命中即**跳过并记为 blocked**，绝不复活；
 *   3. **保留期阻断回流**：即使备份未超期，被删条目也挡；
 *   4. **超期告警**：不是错误，是 `warnings`（派生态，不影响恢复未超期部分）。
 *
 * 为什么单独成模块：`security.js` 管"删得干净"，本模块管"别从旧备份里把它捞回来"，
 * 两者判据不同、责任人不同（前者 CORE，后者运维/管理员），混一起会让"删除完成"与"备份可用"互相掩盖。
 */
import { tombstoneOf, BACKUP_RETENTION, backupRetentionDays } from './security.js'

/**
 * A-10：备份保留期天数。
 * **不重复导出 `BACKUP_RETENTION`** —— 它是 `security.js` 的唯一真源（`{defaultDays, policyVersion}`）；
 * 同名导出会让"按符号查模块"的判据取到另一份（本次就是这么撞上的：判据拿到 `{days,unit}` 而不是
 * `{defaultDays,policyVersion}`）。所以要"单一来源"，不是"看起来一样"。
 */
export const BACKUP_RETENTION_DAYS = backupRetentionDays()
export const BACKUP_RETENTION_SOURCE = Object.freeze({ module: 'security.js', defaultDays: BACKUP_RETENTION.defaultDays, policyVersion: BACKUP_RETENTION.policyVersion })

/**
 * 备份年龄状态。
 * @param {string|number} createdAt 备份创建时间（ISO 或 ms）
 * @param {number} nowMs 逻辑时刻（禁止读墙钟）
 * @returns {{ days:number|null, expired:boolean, overAgeWarning:boolean, reason:string|null }}
 */
export function backupAgeState(createdAt, nowMs, retentionDays = BACKUP_RETENTION_DAYS) {
  const t = typeof createdAt === 'number' ? createdAt : Date.parse(String(createdAt ?? ''))
  const now = Number(nowMs)
  if (!Number.isFinite(t) || !Number.isFinite(now)) {
    // 时间不明 → 保守：视为超期（不得拿不明年龄的备份恢复）
    return { days: null, expired: true, overAgeWarning: true, reason: 'unknown_backup_age' }
  }
  const days = Math.floor((now - t) / 86400000)
  const limit = Number(retentionDays) || BACKUP_RETENTION_DAYS
  return {
    days,
    expired: days > limit,
    overAgeWarning: days > limit,
    reason: days > limit ? `backup_age_${days}d_exceeds_${limit}d` : null,
  }
}

/**
 * 恢复计划：把"备份里的 id"分成可恢复 / 被墓碑挡住两类，并给出超期状态。
 * **不写库**（纯规划），由调用方决定是否真的恢复。
 *
 * @returns {{ restorable:string[], blocked:{id:string,reason:string}[], expired:boolean,
 *             overAgeWarning:boolean, warnings:string[], ageDays:number|null }}
 */
export function planRestore(db, backup = {}) {
  const ids = Array.from(backup.ids ?? backup.memoryIds ?? []).map(String)
  const age = backupAgeState(backup.createdAt ?? backup.created_at, backup.nowMs, backup.retentionDays)

  const warnings = []
  if (age.overAgeWarning) warnings.push(age.reason ?? 'backup_over_age')
  if (age.expired) {
    // 超期备份：整批不许恢复（不是"部分恢复"）
    return {
      restorable: [],
      blocked: ids.map((id) => ({ id, reason: 'backup_expired' })),
      expired: true,
      overAgeWarning: true,
      warnings,
      ageDays: age.days,
    }
  }

  const restorable = []
  const blocked = []
  for (const id of ids) {
    let tomb
    try { tomb = tombstoneOf(db, id) } catch { tomb = { deleted: true, source: 'tombstone_unreadable' } }
    if (tomb && tomb.deleted) {
      blocked.push({ id, reason: `tombstoned:${tomb.source ?? 'unknown'}` })
    } else {
      restorable.push(id)
    }
  }
  if (blocked.length) warnings.push(`tombstone_replay_blocked_${blocked.length}`)
  return { restorable, blocked, expired: false, overAgeWarning: age.overAgeWarning, warnings, ageDays: age.days }
}

/**
 * 墓碑重放（只读）：返回备份里"已被删除"的 id 列表。
 * 与 `planRestore` 的区别：这个只回答"哪些不能回来"，不问年龄。
 */
export function replayTombstones(db, ids = []) {
  const out = []
  for (const id of Array.from(ids).map(String)) {
    let tomb
    try { tomb = tombstoneOf(db, id) } catch { tomb = { deleted: true, source: 'tombstone_unreadable' } }
    if (tomb && tomb.deleted) out.push({ id, source: tomb.source ?? 'unknown' })
  }
  return out
}
