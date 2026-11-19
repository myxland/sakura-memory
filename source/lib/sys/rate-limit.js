/**
 * 本地限流（Q7）：内存令牌窗，防误操作/脚本刷。
 * 重启清零；不是安全边界，只是滥用防护。
 */
const buckets = new Map()

export function take(key, { limit = 10, windowMs = 3600_000, nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const k = String(key)
  const b = buckets.get(k) ?? { start: now, count: 0 }
  if (now - b.start >= windowMs) { b.start = now; b.count = 0 }
  if (b.count >= limit) { buckets.set(k, b); return { ok: false, retryAfterMs: Math.max(0, b.start + windowMs - now), remaining: 0 } }
  b.count += 1
  buckets.set(k, b)
  return { ok: true, remaining: Math.max(0, limit - b.count) }
}

export function resetRateLimits() { buckets.clear() }
