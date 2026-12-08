/** v66 轻量中文时间解析：事件时间 ≠ 记录时间。 */
const DAY = 86400000

function atLocalNoon(date, tz = 'Asia/Hong_Kong') {
  // 只用于排序/时间线；用 ISO，保留时区偏移由调用方决定。
  const d = new Date(date)
  d.setUTCHours(4, 0, 0, 0) // 12:00 +08:00
  return d.toISOString()
}

export function parseTemporal(text = '', { nowMs = Date.now() } = {}) {
  const s = String(text ?? '')
  const now = new Date(nowMs)
  let offsetDays = null
  let recurrence = null
  let scope = 'durable'
  const rel = /今天|今晚|刚刚|刚才|现在/.test(s) ? 0
    : /明天/.test(s) ? 1
      : /后天/.test(s) ? 2
        : /昨天/.test(s) ? -1
          : /前天/.test(s) ? -2
            : /下周/.test(s) ? 7
              : /上周/.test(s) ? -7
                : /下个月/.test(s) ? 30
                  : /上个月/.test(s) ? -30
                    : /明年/.test(s) ? 365
                      : /去年/.test(s) ? -365
                        : null
  if (rel !== null) offsetDays = rel
  if (/每年|每年一次|年年/.test(s)) recurrence = 'yearly'
  else if (/每周|每星期/.test(s)) recurrence = 'weekly'
  else if (/每天|每日/.test(s)) recurrence = 'daily'
  if (rel === 0) scope = 'temporary'
  else if (rel !== null) scope = 'scheduled'
  if (recurrence) scope = 'durable'
  const md = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/)
  let when = null
  if (md) {
    const month = Math.max(0, Math.min(11, Number(md[1]) - 1))
    const day = Math.max(1, Math.min(31, Number(md[2])))
    const d = new Date(now.getFullYear(), month, day, 12, 0, 0, 0)
    if (d.getTime() < nowMs - 30 * DAY) d.setFullYear(d.getFullYear() + 1)
    when = d
  } else if (offsetDays !== null) {
    when = new Date(nowMs + offsetDays * DAY)
  }
  return {
    occurredAt: when ? atLocalNoon(when) : null,
    validUntil: recurrence ? null : null,
    scope,
    recurrence,
    offsetDays,
  }
}
