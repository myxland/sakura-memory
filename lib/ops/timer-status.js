/**
 * 定时器可观测性（v42 清单 34）。
 *
 * 目标：让 drain / learn 这类 `setInterval` 定时器能报出
 * `lastTick` / `nextTick` / `lastError` / `counts`，而不改变原有调度语义
 * （间隔、`unref`、stop）。
 *
 * 本模块只做库层：不 import 任何业务模块，也不改 `lib/index.js`。
 * 后续接入（独立批次）示例：
 *
 *   import { startObservedInterval, createTimerRegistry } from '../ops/timer-status.js'
 *   const timers = createTimerRegistry()
 *   const drain = startObservedInterval({
 *     name: 'channel-drain',
 *     intervalMs: 60000,
 *     run: () => drainDue({ db, registry }),
 *   })
 *   timers.register(drain)
 *   // 路由 / 诊断包读 timers.snapshot()
 *
 * 计数语义（不得混用）：
 *   ticks    实际执行完的次数（成功 + 失败）
 *   success  执行完且没有抛错
 *   failure  执行完但抛错（`lastError` 保留最近一次失败原因）
 *   skipped  因 stopped / 重入而跳过的次数
 *   overlap  上一次还没结束时又到点（同时计入 skipped 与 overlap）
 *
 * 时间字段：
 *   `lastTick` / `nextTick` / `lastErrorAt` 等快照里是 ISO 字符串，同时给 *Ms 毫秒值。
 *   `nextTick` 按「本次 tick 开始时间 + interval」推进，避免漂移累积。
 */

export const TIMER_LIMITS = Object.freeze({
  minIntervalMs: 50,
  maxIntervalMs: 60 * 60 * 1000,
  defaultIntervalMs: 60 * 1000,
  maxErrorLength: 300,
})

function toMs(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function iso(ms) {
  const n = toMs(ms)
  return n === null ? null : new Date(n).toISOString()
}

/** 间隔收敛到 [50ms, 1h]；非法值回退到 fallback（默认 60s）。 */
export function normalizeIntervalMs(value, fallback = TIMER_LIMITS.defaultIntervalMs) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return normalizeIntervalMs(fallback, TIMER_LIMITS.defaultIntervalMs)
  return Math.min(TIMER_LIMITS.maxIntervalMs, Math.max(TIMER_LIMITS.minIntervalMs, Math.round(n)))
}

/** 失败原因压成单行并截断，便于进日志/诊断包（不写堆栈、不写多行）。 */
export function sanitizeTimerError(error) {
  let text
  if (error instanceof Error) text = error.message || error.name || 'error'
  else if (typeof error === 'string') text = error
  else {
    try {
      text = JSON.stringify(error)
    } catch {
      text = String(error)
    }
  }
  const oneLine = String(text ?? 'error').replace(/\s+/g, ' ').trim() || 'error'
  return oneLine.slice(0, TIMER_LIMITS.maxErrorLength)
}

/** 建一个可观测状态对象；不创建真实定时器，便于测试与无宿主环境使用。 */
export function createTimerStatus({ name = 'timer', intervalMs, now = () => Date.now(), startedAt } = {}) {
  const started = toMs(startedAt) ?? toMs(now()) ?? 0
  return {
    name: String(name || 'timer'),
    intervalMs: normalizeIntervalMs(intervalMs),
    startedAt: started,
    stoppedAt: null,
    lastTickAt: null,
    tickStartedAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastError: null,
    lastSkipReason: null,
    lastDurationMs: null,
    inFlight: false,
    stopped: false,
    counts: { ticks: 0, success: 0, failure: 0, skipped: 0, overlap: 0 },
  }
}

/** 下一次预计触发时间（毫秒）；已 stop 返回 null。 */
export function nextTickAt(status) {
  if (!status || status.stopped) return null
  const base = status.inFlight && toMs(status.tickStartedAt) !== null ? status.tickStartedAt : (toMs(status.lastTickAt) ?? status.startedAt)
  return base + status.intervalMs
}

/**
 * 记录一次 tick 结果。
 * - 正常完成：`{ atMs, ok, durationMs }`
 * - 手动跳过：`{ atMs, skipped: true, reason }`（如 drain 未启用）
 */
export function recordTimerTick(status, { atMs, ok = true, error = null, skipped = false, reason = null, durationMs = null } = {}) {
  if (!status) return status
  const at = toMs(atMs) ?? toMs(status.lastTickAt) ?? status.startedAt
  if (skipped) {
    status.counts.skipped += 1
    status.lastSkipReason = reason === null || reason === undefined ? 'skipped' : String(reason)
    if (status.lastSkipReason === 'overlap') status.counts.overlap += 1
    return status
  }
  status.counts.ticks += 1
  status.lastTickAt = at
  status.lastDurationMs = toMs(durationMs) === null ? null : Math.max(0, Number(durationMs))
  if (ok) {
    status.counts.success += 1
    status.lastSuccessAt = at
  } else {
    status.counts.failure += 1
    status.lastError = sanitizeTimerError(error ?? 'unknown_error')
    status.lastErrorAt = at
  }
  return status
}

/**
 * 快照：纯 JSON（无函数、无循环引用），可直接进诊断包 / HTTP 响应。
 * 键名含 lastTick / nextTick / lastError / counts，并同时提供毫秒值。
 */
export function snapshotTimerStatus(status, { now = () => Date.now() } = {}) {
  const next = nextTickAt(status)
  return {
    name: status.name,
    intervalMs: status.intervalMs,
    running: !status.stopped,
    stopped: Boolean(status.stopped),
    inFlight: Boolean(status.inFlight),
    startedAt: iso(status.startedAt),
    startedAtMs: status.startedAt,
    lastTick: iso(status.lastTickAt),
    lastTickMs: toMs(status.lastTickAt),
    nextTick: iso(next),
    nextTickMs: next,
    lastSuccessAt: iso(status.lastSuccessAt),
    lastDurationMs: status.lastDurationMs,
    lastError: status.lastError,
    lastErrorAt: iso(status.lastErrorAt),
    lastSkipReason: status.lastSkipReason,
    counts: { ...status.counts },
    checkedAt: iso(toMs(now()) ?? undefined),
  }
}

/**
 * 把一个异步/同步回调包成「记录成功/失败/重入」的 tick 函数。
 *
 * - 不向调用方抛错（定时器回调里的异常不应变成 unhandled rejection）；
 *   需要报警时传 `onError`。
 * - 上一次未结束时再次触发，记为 `overlap` 跳过，不并发执行。
 */
export function observeTimerTick(status, fn, { now = () => Date.now(), onError = null } = {}) {
  if (!status) throw new TypeError('observeTimerTick: status 不能为空')
  if (typeof fn !== 'function') throw new TypeError('observeTimerTick: fn 必须是函数')
  const clock = () => toMs(now()) ?? Date.now()

  return async function observedTick(...args) {
    if (status.stopped) {
      recordTimerTick(status, { atMs: clock(), skipped: true, reason: 'stopped' })
      return { ok: false, skipped: true, reason: 'stopped' }
    }
    if (status.inFlight) {
      recordTimerTick(status, { atMs: clock(), skipped: true, reason: 'overlap' })
      return { ok: false, skipped: true, reason: 'overlap' }
    }
    status.inFlight = true
    const startedMs = clock()
    status.tickStartedAt = startedMs
    try {
      const result = await fn(...args)
      status.inFlight = false
      status.tickStartedAt = null
      recordTimerTick(status, { atMs: startedMs, ok: true, durationMs: clock() - startedMs })
      return { ok: true, result }
    } catch (error) {
      status.inFlight = false
      status.tickStartedAt = null
      recordTimerTick(status, { atMs: startedMs, ok: false, error, durationMs: clock() - startedMs })
      if (typeof onError === 'function') {
        try {
          onError(error)
        } catch {
          /* 报警回调自身失败不影响定时器 */
        }
      }
      return { ok: false, error: sanitizeTimerError(error) }
    }
  }
}

/**
 * 带观测的 setInterval。返回 `{ name, status, intervalMs, tickNow, snapshot, stop }`，
 * 可直接交给 `createTimerRegistry().register()`。
 *
 * 注入 `timers: { setInterval, clearInterval }` 可在测试里用假时钟，不产生真实等待。
 */
export function startObservedInterval({ name = 'timer', intervalMs, run, now = () => Date.now(), timers = null, immediate = false, onError = null } = {}) {
  if (typeof run !== 'function') throw new TypeError('startObservedInterval: run 必须是函数')
  const status = createTimerStatus({ name, intervalMs, now })
  const tick = observeTimerTick(status, run, { now, onError })
  const schedule = typeof timers?.setInterval === 'function' ? timers.setInterval : setInterval
  const unschedule = typeof timers?.clearInterval === 'function' ? timers.clearInterval : clearInterval
  const handle = schedule(() => {
    void tick()
  }, status.intervalMs)
  handle?.unref?.()

  const entry = {
    name: status.name,
    status,
    intervalMs: status.intervalMs,
    tickNow: tick,
    snapshot: () => snapshotTimerStatus(status, { now }),
    stop() {
      if (status.stopped) return { ok: true, alreadyStopped: true }
      status.stopped = true
      status.stoppedAt = toMs(now()) ?? Date.now()
      try {
        unschedule(handle)
      } catch {
        /* ignore */
      }
      return { ok: true, stoppedAt: iso(status.stoppedAt) }
    },
  }
  if (immediate) void tick()
  return entry
}

/** 定时器状态登记表：给诊断包 / 运维路由一次性拿全部定时器快照。 */
export function createTimerRegistry({ now = () => Date.now() } = {}) {
  const entries = new Map()
  const api = {
    register(timer) {
      const status = timer?.status ?? timer
      if (!status || typeof status.name !== 'string' || !status.name) throw new TypeError('register: 定时器必须有 name')
      entries.set(status.name, timer?.status ? timer : { name: status.name, status, snapshot: () => snapshotTimerStatus(status, { now }) })
      return status.name
    },
    get(name) {
      return entries.get(String(name)) ?? null
    },
    list() {
      return [...entries.keys()].sort()
    },
    snapshot() {
      return [...entries.values()].map((entry) => entry.snapshot()).sort((a, b) => a.name.localeCompare(b.name))
    },
    stale(options = {}) {
      return findStaleTimers(api.snapshot(), { nowMs: toMs(now()) ?? Date.now(), ...options })
    },
    unregister(name) {
      return entries.delete(String(name))
    },
    clear() {
      entries.clear()
    },
  }
  return api
}

/**
 * 找出「超过 N 倍 interval 没有 tick」的定时器；已停止的不算。
 * 默认阈值 `intervalMs * 3`，用于诊断定时器是否还活着。
 */
export function findStaleTimers(snapshots, { nowMs = Date.now(), staleAfterMs = null } = {}) {
  const now = toMs(nowMs) ?? Date.now()
  const fixedLimit = toMs(staleAfterMs)
  const out = []
  for (const snap of Array.isArray(snapshots) ? snapshots : []) {
    if (!snap || snap.stopped) continue
    const limit = fixedLimit !== null && fixedLimit > 0 ? fixedLimit : Math.max(Number(snap.intervalMs) * 3, 1000)
    const last = toMs(snap.lastTickMs) ?? toMs(snap.startedAtMs) ?? now
    const overdueMs = now - last
    if (overdueMs > limit) out.push({ name: snap.name, overdueMs, limitMs: limit, lastTick: snap.lastTick ?? null })
  }
  return out.sort((a, b) => b.overdueMs - a.overdueMs)
}
