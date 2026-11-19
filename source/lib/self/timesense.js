/**
 * 时间感：知道"上次说话是多久前"，并据此调整这一轮的表达。
 */
export function lastInteractionAt(db) {
  let at = 0
  try {
    const a = db.prepare('SELECT MAX(at) AS at FROM reply_samples').get()?.at
    const b = db.prepare('SELECT MAX(created_at) AS at FROM memories').get()?.at
    for (const x of [a, b]) {
      const t = x ? Date.parse(x) : NaN
      if (Number.isFinite(t) && t > at) at = t
    }
  } catch {
    /* ignore */
  }
  return at || null
}

export function gapPhrase(ms) {
  const n = Number(ms)
  if (!Number.isFinite(n) || n < 0) return ''
  const min = Math.floor(n / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d} 天前`
  return `${Math.floor(d / 30)} 个月前`
}

/** @returns {{gapMs:number|null, phrase:string}} */
export function timeSense(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const last = lastInteractionAt(db)
  if (!last) return { gapMs: null, phrase: '' }
  const gap = Math.max(0, now - last)
  return { gapMs: gap, phrase: gapPhrase(gap) }
}
