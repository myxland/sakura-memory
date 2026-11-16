/**
 * Mind Core 1A · 进程锁（S5）
 *
 * 已裁定契约：并发启动、心跳过期、旧实例存活、PID 不存在/复用、实例标识不可验证、
 * CAS 接管、仅当前实例释放、接管完成后才恢复 pending。
 *
 * 存储：复用现有 `state_kv`（k/v/updated_at），**不新增表**。
 * 所有读-判-写都在 BEGIN IMMEDIATE 事务内完成（CAS 语义）。
 * 注意：withTx 回调收到的是受限事务对象 {run,get,all}，不是裸 db。
 */
import { withTx } from './dal.js'

// P1-04：与 v4.2 设计一致（原为 'mc:lock:writer'）
export const LOCK_KEY = 'core:writer_lock'
// P1-04：TTL = 3 × 心跳周期（5s × 3）
export const DEFAULT_TTL_MS = 15000
export const HEARTBEAT_INTERVAL_MS = 5000

export class LockError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'LockError'
    this.code = code
    Object.assign(this, extra)
  }
}

function parseRow(row) {
  if (!row) return null
  try {
    const parsed = JSON.parse(row.v)
    if (!parsed || typeof parsed !== 'object') return { unverifiable: true, raw: row.v, updatedAt: row.updated_at }
    return parsed
  } catch {
    return { unverifiable: true, raw: row.v, updatedAt: row.updated_at }
  }
}

const readHolder = (q) => parseRow(q.get('SELECT v, updated_at FROM state_kv WHERE k = ?', LOCK_KEY))

const writeHolder = (q, payload, at) => q.run(
  `INSERT INTO state_kv (k, v, updated_at) VALUES (?,?,?)
   ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`,
  LOCK_KEY, JSON.stringify(payload), at,
)

/**
 * P1：条件写入（CAS）。只有当库里当前记录的原文仍等于 expectRaw 时才写入。
 * 返回 true 表示本事务赢得了这次竞争；false 表示期间有人改过（调用方必须按竞争处理）。
 * expectRaw === null 表示"必须不存在"（首次获取）。
 */
export const casWriteHolder = (q, expectRaw, payload, at) => {
  const v = JSON.stringify(payload)
  if (expectRaw === null) {
    const r = q.run(
      'INSERT INTO state_kv (k, v, updated_at) VALUES (?,?,?) ON CONFLICT(k) DO NOTHING',
      LOCK_KEY, v, at,
    )
    return Number(r?.changes ?? 0) === 1
  }
  const r = q.run(
    'UPDATE state_kv SET v = ?, updated_at = ? WHERE k = ? AND v = ?',
    v, at, LOCK_KEY, expectRaw,
  )
  return Number(r?.changes ?? 0) === 1
}

const clearHolder = (q) => q.run('DELETE FROM state_kv WHERE k = ?', LOCK_KEY)

const isExpired = (holder, nowMs, ttlMs) => {
  const beat = Date.parse(holder?.heartbeatAt ?? holder?.acquiredAt ?? '')
  if (!Number.isFinite(beat)) return false        // 无可用心跳 → 不判过期（保守）
  return nowMs - beat >= ttlMs
}

/** D-5：ttlMs 必须是有限正数，否则拒绝（负数会让活锁立即"过期"） */
const assertTtl = (ttlMs) => {
  if (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new LockError('E_LOCK_TTL', `ttlMs 必须是有限正数，收到 ${String(ttlMs)}`)
  }
}

/** D-6：空串/空白 boot id 等同未知（否则会被当成"换了机器"而免证明接管） */
const normBoot = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null)

/** 申请锁；**任何**已有锁（含过期、损坏）都拒绝——过期只能走 takeoverIfExpired */
export function acquire(db, options = {}) {
  const { instanceId, pid = null, ttlMs = DEFAULT_TTL_MS, now = () => Date.now(), hostBootId = null, bootedAt = null, schemaVersion = null } = options
  if (!instanceId) throw new LockError('E_LOCK_INSTANCE_ID', 'instanceId 必填')
  assertTtl(ttlMs)
  const bootId = normBoot(hostBootId)
  const nowMs = now()
  const at = new Date(nowMs).toISOString()
  const { value } = withTx(db, (q) => {
    const curRaw = q.get('SELECT v FROM state_kv WHERE k = ?', LOCK_KEY)?.v ?? null
    const cur = parseRow(curRaw === null ? null : { v: curRaw })
    if (cur) {
      const reason = cur.unverifiable
        ? 'corrupt_holder_requires_takeover'
        : (isExpired(cur, nowMs, ttlMs) ? 'expired_requires_takeover' : 'held')
      return { acquired: false, reason, owner: cur.instanceId ?? null }
    }
    // P1：首次获取也走 CAS——并发下若他人先写入，这里必须判为竞争失败
    const won = casWriteHolder(q, null, { instanceId, pid, hostBootId: bootId, bootedAt, schemaVersion, acquiredAt: at, heartbeatAt: at }, at)
    if (!won) return { acquired: false, reason: 'cas_conflict' }
    return { acquired: true, tookOver: false }
  })
  return value
}

/** 心跳：只有当前实例能续期 */
export function heartbeat(db, options = {}) {
  const { instanceId, now = () => Date.now() } = options
  const at = new Date(now()).toISOString()
  const { value } = withTx(db, (q) => {
    const cur = readHolder(q)
    if (!cur || cur.instanceId !== instanceId) {
      throw new LockError('E_LOCK_NOT_OWNER', '心跳只能由当前持有实例发起', { owner: cur?.instanceId ?? null })
    }
    writeHolder(q, { ...cur, heartbeatAt: at }, at)
    return { ok: true, heartbeatAt: at }
  })
  return value
}

/** 释放：只有当前实例能释放 */
export function release(db, options = {}) {
  const { instanceId, now = () => Date.now() } = options
  const at = new Date(now()).toISOString()
  const { value } = withTx(db, (q) => {
    const cur = readHolder(q)
    if (!cur || cur.instanceId !== instanceId) {
      throw new LockError('E_LOCK_NOT_OWNER', '只有当前持有实例可以释放', { owner: cur?.instanceId ?? null, at })
    }
    clearHolder(q)
    return { released: true }
  })
  return value
}

/**
 * 过期锁接管（CAS）。判定顺序（先安全后接管）：
 *   1 无锁 → 直接取
 *   2 实例标识不可验证 → unverifiable_instance（拒绝）
 *   3 未过期 → not_expired
 *   4 持有者 PID 仍存活 → pid_alive_unverifiable（可能 PID 复用，拒绝）
 *   5 否则接管
 */
export function takeoverIfExpired(db, options = {}) {
  const { instanceId, pid = null, ttlMs = DEFAULT_TTL_MS, now = () => Date.now(), isPidAlive = null, hostBootId = null, bootedAt = null, schemaVersion = null, hostBootVerifiable = true } = options
  if (!instanceId) throw new LockError('E_LOCK_INSTANCE_ID', 'instanceId 必填')
  assertTtl(ttlMs)
  const bootId = normBoot(hostBootId)
  // 必须显式提供可验证的活性探测；缺省一律拒绝接管
  if (typeof isPidAlive !== 'function') {
    return { acquired: false, reason: 'liveness_unverifiable' }
  }
  const nowMs = now()
  const at = new Date(nowMs).toISOString()
  const { value } = withTx(db, (q) => {
    const curRaw = q.get('SELECT v FROM state_kv WHERE k = ?', LOCK_KEY)?.v ?? null
    const cur = parseRow(curRaw === null ? null : { v: curRaw })
    if (!cur) {
      // D-1：空锁路径也必须写 boot 元数据，否则该实例此后永远走不到 boot_id_changed
      writeHolder(q, { instanceId, pid, hostBootId: bootId, bootedAt, schemaVersion, acquiredAt: at, heartbeatAt: at }, at)
      return { acquired: true, tookOver: false }
    }
    if (cur.unverifiable || typeof cur.instanceId !== 'string' || cur.instanceId.length === 0) {
      return { acquired: false, reason: 'unverifiable_instance' }
    }
    // D5：PID 明确不存在即可立即接管，不必等 TTL 到期
    const pidKnownDead = cur.pid !== null && cur.pid !== undefined && isPidAlive(cur.pid) === false
    if (!isExpired(cur, nowMs, ttlMs) && !pidKnownDead) {
      return { acquired: false, reason: 'not_expired', owner: cur.instanceId }
    }
    // 契约 §3①：boot id 不同 ⇒ 旧进程必已退出（即使 PID 被复用也可接管）
    // P2-01：只有**可验证**的启动标识（Linux kernel boot_id）才能作为"换了启动周期"的证据；
    // 推算值（uptime）在时钟跳变/秒级碰撞下都可能误判，因此只用于诊断，不用于接管。
    const bootDiffers = hostBootVerifiable === true
      && bootId !== null && cur.hostBootId !== null
      && cur.hostBootId !== undefined && String(bootId) !== String(cur.hostBootId)
    if (!bootDiffers) {
      // 无 PID ⇒ 无法证明已退出（不得跳过探测，N16）
      if (cur.pid === null || cur.pid === undefined) {
        return { acquired: false, reason: 'liveness_unverifiable', owner: cur.instanceId, pid: null }
      }
      const alive = isPidAlive(cur.pid)
      // 只接受布尔结果；其它一律视为未知（N3）
      if (alive !== true && alive !== false) {
        return { acquired: false, reason: 'liveness_unknown', owner: cur.instanceId, pid: cur.pid }
      }
      if (alive === true) {
        return { acquired: false, reason: 'pid_alive_unverifiable', owner: cur.instanceId, pid: cur.pid }
      }
    }
    // P1：显式 CAS——以"刚才读到的记录原文"为条件写入；期间被他人改动则判定竞争失败。
    // 仅靠 BEGIN IMMEDIATE 串行化不等于 CAS（审批意见 P1）。
    const won = casWriteHolder(q, curRaw, {
      instanceId, pid, hostBootId: bootId, bootedAt, schemaVersion,
      acquiredAt: at, heartbeatAt: at, tookOverFrom: cur.instanceId, tookOverReason: bootDiffers ? 'boot_id_changed' : 'pid_gone',
    }, at)
    if (!won) return { acquired: false, reason: 'cas_conflict' }
    return { acquired: true, tookOver: true, previousOwner: cur.instanceId, reason: bootDiffers ? 'boot_id_changed' : 'pid_gone' }
  })
  return value
}

/** 接管后恢复 pending：只有当前持有者能调用 */
export function resumePending(db, options = {}) {
  const { instanceId, limit = 100 } = options
  const { value } = withTx(db, (q) => {
    const cur = readHolder(q)
    if (!cur || cur.instanceId !== instanceId) {
      throw new LockError('E_LOCK_NOT_OWNER', '只有接管后的当前实例可以恢复 pending', { owner: cur?.instanceId ?? null })
    }
    const rows = q.all(
      `SELECT scope_type, scope_id, operation_id, status, updated_at FROM operation_keys
        WHERE status = 'pending' ORDER BY updated_at ASC LIMIT ?`, limit,
    )
    return { resumed: rows.length, operations: rows }
  })
  return value
}

/** 只读快照 */
export function inspectLock(db) {
  const row = db.prepare('SELECT v, updated_at FROM state_kv WHERE k = ?').get(LOCK_KEY)
  return parseRow(row)
}

export default Object.freeze({ acquire, heartbeat, release, takeoverIfExpired, resumePending, inspectLock, LOCK_KEY, DEFAULT_TTL_MS })
