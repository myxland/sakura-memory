/**
 * 写权与实例：进程级互斥、心跳、世代号、接管。
 *
 * 设计依据：v4.0 §10.4（占用权三态 free/held/unknown；写权只能由 OS 排他锁授予；
 * 心跳过期不授予写权；不支持文件锁的环境拒绝多实例）。
 *
 * 偏离（已登记 DEVIATIONS D-002）：Node 核心无 flock/LockFileEx，
 * 本实现用「O_EXCL 锁文件 + pid 存活探测 + 心跳 + inode 复核 + 世代号」，
 * 语义上等价于「单写者 + 陈旧锁可回收」，但**不是内核级锁**。
 *
 * 关键约束：
 * - `unknown`（心跳超时但进程存活/不可判定）→ 只读，且**不得**自动接管。
 * - `--take-over` 的合法语义是「先确认旧进程已终止，再取锁」，不是抢锁。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { layout, looksLikeNetworkFs } from './paths.js'
import { writeJsonAtomic, statSafe } from '../util/atomic.js'
import { ulid } from '../util/ids.js'

const HEARTBEAT_MS = 5_000
const STALE_MS = 60_000

function hostName() {
  return os.hostname()
}

function bootId() {
  // 进程启动标识：同一进程内稳定，重启即变
  return `${process.pid}-${Math.floor(Date.now() / 1000)}`
}

/** pid 是否存活（同机才可信；跨机一律 unknown） */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM = 存在但无权限（视为存活）；ESRCH = 不存在
    return error && error.code === 'EPERM'
  }
}

/**
 * 读取当前实例声明。
 * @returns {null | {core_id:string, pid:number, host:string, boot_id:string, epoch:number, started_at:string, heartbeat_at:string, chain_id:string}}
 */
export function readInstance(dataDir) {
  const L = layout(dataDir)
  const st = statSafe(L.instance)
  if (!st) return null
  try {
    return JSON.parse(fs.readFileSync(L.instance, 'utf8'))
  } catch {
    return null
  }
}

/**
 * 判定占用权状态。
 * @returns {{state:'free'|'held'|'unknown', reason:string, instance:object|null, sameHost:boolean, ageMs:number|null}}
 */
export function inspectOwnership(dataDir, nowMs = Date.now()) {
  const inst = readInstance(dataDir)
  if (!inst) return { state: 'free', reason: '无实例声明', instance: null, sameHost: false, ageMs: null }
  if (inst.released === true) {
    return { state: 'free', reason: '上一任已正常释放', instance: inst, sameHost: inst.host === hostName(), ageMs: null }
  }
  const hb = Date.parse(inst.heartbeat_at || '') || null
  const ageMs = hb ? nowMs - hb : null
  const sameHost = inst.host === hostName()
  // 同机 PID 死亡是比心跳更强的证据：进程崩了但心跳还新鲜时必须释放写权
  if (sameHost && Number.isInteger(inst.pid) && inst.pid > 0 && !pidAlive(inst.pid)) {
    return { state: 'free', reason: '同机旧进程已退出（心跳虽新但 PID 已消失）', instance: inst, sameHost, ageMs }
  }
  if (ageMs !== null && ageMs <= STALE_MS) {
    return { state: 'held', reason: '心跳有效', instance: inst, sameHost, ageMs }
  }
  if (sameHost && Number.isInteger(inst.pid) && !pidAlive(inst.pid)) {
    return { state: 'free', reason: '同机旧进程已退出', instance: inst, sameHost, ageMs }
  }
  return { state: 'unknown', reason: '心跳过期且无法证明旧进程已退出', instance: inst, sameHost, ageMs }
}

/**
 * 获取写权。
 * @param {string} dataDir
 * @param {{takeOver?: boolean, coreId?: string, nowMs?: number}} [opts]
 * @returns {{
 *   ok: boolean, mode: 'write'|'readonly', state: string, reason: string,
 *   epoch: number|null, instance: object|null, release: () => void,
 *   guard: () => ({ok:boolean, reason:string}), heartbeat: () => object|null, stopHeartbeat: () => void
 * }}
 */
export function acquire(dataDir, opts = {}) {
  const L = layout(dataDir)
  const nowMs = opts.nowMs ?? Date.now()

  const readonly = (state, reason, instance) => ({
    ok: false,
    mode: 'readonly',
    state,
    reason,
    epoch: null,
    instance,
    release: () => {},
    guard: () => ({ ok: false, reason: '只读：未持有写权' }),
    heartbeat: () => null,
    stopHeartbeat: () => {},
  })

  if (looksLikeNetworkFs(dataDir)) {
    return readonly('unknown', '数据目录位于网络盘，锁语义不可靠；按 §10.4-④ 拒绝多实例运行', readInstance(dataDir))
  }

  const own = inspectOwnership(dataDir, nowMs)
  if (own.state === 'held') return readonly('held', '另一个实例持有写权（心跳有效）', own.instance)
  if (own.state === 'unknown' && !opts.takeOver) {
    return readonly('unknown', '旧实例状态未知（心跳过期但未证明退出）；需要先终止旧进程再接管', own.instance)
  }
  if (own.state === 'unknown' && opts.takeOver) {
    const inst = own.instance
    if (inst && inst.host === hostName() && pidAlive(inst.pid)) {
      return readonly('unknown', `takeOver 被拒绝：pid ${inst.pid} 仍存活，必须先终止它`, inst)
    }
  }

  const prevEpoch = Number.isInteger(own.instance?.epoch) ? own.instance.epoch : 0
  const epoch = prevEpoch + 1
  const chainId = own.instance?.chain_id || `c_${ulid(nowMs).slice(-10).toLowerCase()}`
  const record = {
    core_id: opts.coreId || own.instance?.core_id || `core_${ulid(nowMs).slice(-8).toLowerCase()}`,
    pid: process.pid,
    host: hostName(),
    boot_id: bootId(),
    epoch,
    chain_id: chainId,
    started_at: new Date(nowMs).toISOString(),
    heartbeat_at: new Date(nowMs).toISOString(),
    lock_inode: null,
  }

  // O_EXCL 锁文件：拿到才算写者
  let fd
  try {
    fd = fs.openSync(L.lock, 'wx', 0o600)
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, epoch, at: record.started_at }))
    fs.closeSync(fd)
    fd = undefined
    const st = fs.statSync(L.lock)
    record.lock_inode = st.ino
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {
        /* ignore */
      }
    }
    if (error && error.code === 'EEXIST') {
      // 锁文件存在但实例声明已判定可回收：回收陈旧锁
      try {
        fs.unlinkSync(L.lock)
        const fd2 = fs.openSync(L.lock, 'wx', 0o600)
        fs.writeFileSync(fd2, JSON.stringify({ pid: process.pid, epoch, at: record.started_at }))
        fs.closeSync(fd2)
        const st = fs.statSync(L.lock)
        record.lock_inode = st.ino
      } catch (e2) {
        return readonly('held', `取锁失败：${e2 && e2.code}`, own.instance)
      }
    } else {
      return readonly('unknown', `取锁失败：${error && error.code}`, own.instance)
    }
  }

  writeJsonAtomic(L.instance, record)

  let timer = null
  let stopped = false

  const guard = () => {
    if (stopped) return { ok: false, reason: '已释放' }
    const cur = readInstance(dataDir)
    if (!cur) return { ok: false, reason: '实例声明丢失' }
    if (cur.epoch !== epoch || cur.pid !== process.pid) {
      return { ok: false, reason: `写权已被 epoch ${cur.epoch} 接管` }
    }
    const st = statSafe(L.lock)
    if (!st || (record.lock_inode && st.ino !== record.lock_inode)) {
      return { ok: false, reason: '锁文件已被替换（inode 不符）' }
    }
    return { ok: true, reason: 'ok' }
  }

  const heartbeat = () => {
    const g = guard()
    if (!g.ok) {
      stopHeartbeat()
      return null
    }
    const cur = readInstance(dataDir) || record
    const next = { ...cur, heartbeat_at: new Date().toISOString() }
    writeJsonAtomic(L.instance, next)
    return next
  }

  const stopHeartbeat = () => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  timer = setInterval(heartbeat, HEARTBEAT_MS)
  if (typeof timer.unref === 'function') timer.unref()

  const release = () => {
    if (stopped) return
    stopped = true
    stopHeartbeat()
    const st = statSafe(L.lock)
    if (st && (!record.lock_inode || st.ino === record.lock_inode)) {
      try {
        fs.unlinkSync(L.lock)
      } catch {
        /* ignore */
      }
    }
    const cur = readInstance(dataDir)
    if (cur && cur.epoch === epoch && cur.pid === process.pid) {
      const closed = { ...cur, pid: 0, heartbeat_at: new Date(0).toISOString(), released: true }
      writeJsonAtomic(L.instance, closed)
    }
  }

  return {
    ok: true,
    mode: 'write',
    state: 'free',
    reason: '获得写权',
    epoch,
    instance: record,
    release,
    guard,
    heartbeat,
    stopHeartbeat,
  }
}

/** 读取「最后一次写入的连续序号」（供诊断与备份切点使用） */
export function readLedgerFromInstance(dataDir) {
  const inst = readInstance(dataDir)
  return inst?.chain_id || null
}

export const __internals = { HEARTBEAT_MS, STALE_MS, hostName }
