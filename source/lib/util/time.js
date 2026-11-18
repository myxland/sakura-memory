/**
 * 时间语义：ISO UTC 存储 + 本地日期归属 + 时区/夏令时处理。
 *
 * 设计依据：v4.0 §7.1（跨午夜/时区/夏令时）、附录 E（created_at / local_date / tz_offset）。
 *
 * 约束：
 * - 存储一律 ISO8601 UTC（created_at）。
 * - 「哪一天」按本地日期归属，写入时同时记 local_date 与 tz_offset。
 * - 夏令时空档跳过；重复档只取较早一次（§7.1）。
 * - 不引入依赖：时区信息通过 Intl 获取。
 */

export function nowMs() {
  return Date.now()
}

export function toIso(ms = Date.now()) {
  return new Date(ms).toISOString()
}

export function fromIso(iso) {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : null
}

function tzParts(ms, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'longOffset',
  })
  const parts = dtf.formatToParts(new Date(ms))
  const get = (t) => parts.find((p) => p.type === t)?.value
  const offsetRaw = get('timeZoneName') || 'GMT+00:00'
  // 'GMT+08:00' / 'GMT' / 'GMT-03:30'
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(offsetRaw)
  let offsetMin = 0
  if (m) {
    offsetMin = (Number(m[2]) * 60 + Number(m[3])) * (m[1] === '-' ? -1 : 1)
  }
  let hour = Number(get('hour'))
  if (hour === 24) hour = 0 // 某些平台把 24:00 归到次日
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour,
    minute: Number(get('minute')),
    second: Number(get('second')),
    offsetMin,
  }
}

/**
 * 本地分解（供 O(1) 运算使用；比逐分钟扫描快 4 个数量级）。
 * @returns {{year:number, month:number, day:number, hour:number, minute:number, second:number, offsetMin:number}}
 */
export function localParts(ms = Date.now(), timeZone = 'UTC') {
  return tzParts(ms, timeZone)
}

/** 本地日期 YYYY-MM-DD */
export function localDate(ms = Date.now(), timeZone = 'UTC') {
  const p = tzParts(ms, timeZone)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/** 本地时区偏移（分钟，东八区=480） */
export function tzOffsetMinutes(ms = Date.now(), timeZone = 'UTC') {
  return tzParts(ms, timeZone).offsetMin
}

/** 偏移的 ISO 形式，如 +08:00 */
export function tzOffsetText(ms = Date.now(), timeZone = 'UTC') {
  const off = tzOffsetMinutes(ms, timeZone)
  const sign = off < 0 ? '-' : '+'
  const abs = Math.abs(off)
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
}

/** 本地「一天中的第几分钟」（0–1439） */
export function minuteOfDay(ms = Date.now(), timeZone = 'UTC') {
  const p = tzParts(ms, timeZone)
  return p.hour * 60 + p.minute
}

/**
 * 把「本地日期 + 分钟数」解析为 UTC 毫秒（O(1)：用候选偏移反推 + 校验，不逐分钟扫描）。
 * - 夏令时空档（该本地时间不存在）→ 返回 null（调用方跳过）
 * - 重复档（同一本地时间出现两次）→ 返回较早的一次
 * @param {string} date 'YYYY-MM-DD'
 * @param {number} minutes 0–1439（允许 ≥1440 表示次日，由调用方换算日期）
 * @param {string} timeZone
 */
export function resolveLocalPoint(date, minutes, timeZone = 'UTC') {
  const [y, mo, d] = date.split('-').map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) return null
  const dayCarry = Math.floor(minutes / 1440)
  const mod = ((minutes % 1440) + 1440) % 1440
  const targetHour = Math.floor(mod / 60)
  const targetMinute = mod % 60

  // 朴素 UTC 猜测（把目标本地时间当成 UTC）
  const naive = Date.UTC(y, mo - 1, d, targetHour, targetMinute, 0, 0) + dayCarry * 86_400_000
  // 取三个时刻的偏移作为候选（覆盖夏令时切换前后）
  const offsets = new Set([
    tzParts(naive - 12 * 3_600_000, timeZone).offsetMin,
    tzParts(naive, timeZone).offsetMin,
    tzParts(naive + 12 * 3_600_000, timeZone).offsetMin,
  ])
  const matches = []
  for (const off of offsets) {
    const t = naive - off * 60_000
    const p = tzParts(t, timeZone)
    if (p.year === y && p.month === mo && p.day === d + dayCarry && p.hour === targetHour && p.minute === targetMinute) {
      matches.push(t)
    }
  }
  if (matches.length === 0) return null
  return Math.min(...matches) // 重复档取较早
}

/** 加天数（按 UTC 毫秒；用于保留期等近似计算） */
export function addDays(ms, days) {
  return ms + days * 86_400_000
}

/** 人类可读的相对时间（诊断用，不用于界面正式文案） */
export function humanAge(fromMs, toMs = Date.now()) {
  const diff = Math.max(0, toMs - fromMs)
  const min = Math.floor(diff / 60_000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  return `${d} 天前`
}
