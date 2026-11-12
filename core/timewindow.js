/**
 * 时间窗解析（切片 A：W7 双钟点 + W8 相对日）
 *
 * 三层分离（人类裁决 2026-11-11）：
 *   ① interval_constructible —— 是否真的构造出 ≥1 个候选区间（看 |C|，不看"解析是否成功"）
 *   ② precision              —— 边界表达的表达精度（{left,right,aggregate}），**不由跨度推导**
 *   ③ normalized             —— 是否满足 N1–N4 权威归一化；必须是布尔，不得为 'unknown'
 * 约束：normalized ⇒ interval_constructible（单向）；反向不成立。
 *
 * 未实现族 / 解析失败 / 无候选 三者**分开记录**，不得合并成同一个空值。
 */
export const WINDOW_STATUS = Object.freeze({
  OK: 'ok',
  FAMILY_NOT_IMPLEMENTED: 'family_not_implemented',
  UNPARSABLE: 'unparsable',
  NO_CANDIDATES: 'no_candidates',
  TIMEZONE_MISSING: 'timezone_missing',
  TIMEZONE_INVALID: 'timezone_invalid',
  LOCAL_TIME_NONEXISTENT: 'local_time_nonexistent',
})

/** A-1：W7/W8/W5 均要求显式 IANA 时区 */
/**
 * 时区可用性判定（L2 补充授权 2026-11-12）
 * 异常分类：**只**把非法时区导致的 `RangeError` 视为"不可用"；
 * 其他异常（如内部 `TypeError`）原样继续抛出，不得伪装成非法时区。
 */
const tzCheck = (tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0))
    return true
  } catch (e) {
    if (e instanceof RangeError) return false
    throw e
  }
}
const tzOk = (tz) => typeof tz === 'string' && tz.trim() !== '' && tzCheck(tz)
const tzStatus = (tz) => (typeof tz === 'string' && tz.trim() !== '' ? WINDOW_STATUS.TIMEZONE_INVALID : WINDOW_STATUS.TIMEZONE_MISSING)

// ── 时区工具（不引入依赖；用 Intl 取当地日历分量，边界各自换算，避免固定 168h）

/** 校验 IANA 时区是否可用（异常分类同 tzCheck：只吞 RangeError） */
function tzValid(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false
  return tzCheck(tz)
}

/** 某瞬间在指定时区的当地日历分量 */
function zonedParts(ms, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  const p = Object.fromEntries(dtf.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  const hour = Number(p.hour) % 24
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), H: hour, M: Number(p.minute), S: Number(p.second) }
}

/** 某瞬间在指定时区的当地墙钟（G-C1：供 provenance 使用） */
const pad2 = (n) => String(n).padStart(2, '0')
function localWall(ms, tz) {
  const p = zonedParts(ms, tz)
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)}T${pad2(p.H)}:${pad2(p.M)}`
}
/** 某瞬间在该时区的 UTC 偏移（分钟）；+480 表示 UTC+8 */
function offsetMinutesOf(ms, tz) {
  const p = zonedParts(ms, tz)
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.H, p.M, p.S) - ms) / 60000)
}
/** 构造候选的 provenance（G-C1）。信息不可得时返回 null，**不伪造** */
function provenanceOf(startMs, endMs, tz, dstFold) {
  try {
    return {
      localStart: localWall(startMs, tz),
      localEnd: localWall(endMs, tz),
      startOffsetMinutes: offsetMinutesOf(startMs, tz),
      endOffsetMinutes: offsetMinutesOf(endMs, tz),
      dstFold: dstFold === true,
    }
  } catch (e) {
    if (e instanceof RangeError) return null
    throw e
  }
}

/** 当地 (y,m,d,H,M) → UTC 毫秒（两次逼近，兼容 DST） */
function localToUtc(y, m, d, H, M, tz) {
  const guess = Date.UTC(y, m - 1, d, H, M, 0)
  let ms = guess
  for (let i = 0; i < 3; i += 1) {
    const p = zonedParts(ms, tz)
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.H, p.M, p.S)
    const want = Date.UTC(y, m - 1, d, H, M, 0)
    const diff = want - asUtc
    if (diff === 0) break
    ms += diff
  }
  return ms
}

/** 当地日历时间 → UTC（严格版）：
 *  - 先迭代求解，再回验当地分量；
 *  - 得到两个候选（含 DST 回拨的重复时刻），按回验结果分类：
 *    ok（唯一）/ ambiguous（重复，两个都成立）/ nonexistent（不存在，如春季跳过的 02:00）。 */
function localToUtcStrict(y, m, d, H, M, tz) {
  // G-C1 修复：原实现用"从猜测点迭代逼近"，三个初值都收敛到**同一个**解，
  // 导致 DST fold 的第二个实例被静默丢弃（永远判不了 ambiguous）。
  // 改为：取墙钟前后 12 小时的实际偏移做候选，逐个回验墙钟是否一致。
  const wallUtc = Date.UTC(y, m - 1, d, H, M, 0)
  const wallStr = `${y}-${pad2(m)}-${pad2(d)}T${pad2(H)}:${pad2(M)}`
  const offA = offsetMinutesOf(wallUtc - 12 * 3600000, tz)
  const offB = offsetMinutesOf(wallUtc + 12 * 3600000, tz)
  const msList = []
  for (const off of new Set([offA, offB])) {
    const ms = wallUtc - off * 60000
    if (localWall(ms, tz) === wallStr) msList.push(ms)
  }
  const uniq = [...new Set(msList)].sort((a, b) => a - b)
  if (uniq.length === 0) return { status: 'nonexistent', msList: [] }
  if (uniq.length === 1) return { status: 'ok', msList: uniq }
  return { status: 'ambiguous', msList: uniq }
}

/** 当地日期所在周的星期一（Gregorian，周一为周首） */
function mondayOf(y, m, d) {
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()   // 0=Sun
  const back = (dow + 6) % 7                                // Mon=0 … Sun=6
  const base = new Date(Date.UTC(y, m - 1, d) - back * 86400000)
  return { y: base.getUTCFullYear(), m: base.getUTCMonth() + 1, d: base.getUTCDate() }
}

/** 周窗：weeksAgo=0 本周, 1 上周, -1 下周；返回左闭右开 [startMs, endMs) */
export function weekWindow(weeksAgo, { now = new Date(), timezone } = {}) {
  const p = zonedParts(now.getTime(), timezone)
  const mon = mondayOf(p.y, p.m, p.d)
  const shiftDays = -7 * weeksAgo
  const monShifted = new Date(Date.UTC(mon.y, mon.m - 1, mon.d) + shiftDays * 86400000)
  const my = monShifted.getUTCFullYear(), mm = monShifted.getUTCMonth() + 1, md = monShifted.getUTCDate()
  const next = new Date(Date.UTC(my, mm - 1, md) + 7 * 86400000)
  const startMs = localToUtc(my, mm, md, 0, 0, timezone)
  const endMs = localToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timezone)
  // G-C1：仅用于标注，**不影响** startMs/endMs 的取值
  const sStrict = localToUtcStrict(my, mm, md, 0, 0, timezone)
  const eStrict = localToUtcStrict(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timezone)
  const foldW = sStrict.status === 'ambiguous' || eStrict.status === 'ambiguous'
  return { startMs, endMs, startStrict: sStrict, endStrict: eStrict, localStart: { y: my, m: mm, d: md }, foldW, hours: (endMs - startMs) / 3600000 }
}

// 钟点单元（W7）：数字字面 → 24h 读法集合
const HOUR_UNITS = {
  零点: [0], 一点: [1, 13], 两点: [2, 14], 三点: [3, 15], 四点: [4, 16],
  五点: [5, 17], 六点: [6, 18], 七点: [7, 19], 八点: [8, 20], 九点: [9, 21],
  十点: [10, 22], 十一点: [11, 23], 十二点: [12, 0],
}
// 相对日（W8）：token → 相对今天的偏移天数
const DAY_OFFSETS = { 前天: -2, 昨天: -1, 昨日: -1, 今天: 0, 今日: 0, 明天: 1, 明日: 1 }
// 已识别但未实现的族（明示，不伪造）
const UNIMPLEMENTED_FAMILY_RES = [
  { family: 'W1', re: /(今年|去年)/ },
  { family: 'W2', re: /(本月|上月|下月|\d{1,2}\s*月)/ },
  { family: 'W6', re: /(\d{4}\s*年)/ },
]

/** 按最长匹配取钟点单元（避免「十一点」被读成「一点」） */
function extractHours(text) {
  const declOrder = Object.keys(HOUR_UNITS)            // 词表声明顺序（显式基准）
  const keys = declOrder.slice().sort((a, b) => (b.length - a.length) || (declOrder.indexOf(a) - declOrder.indexOf(b)))
  const taken = []
  const out = []
  for (const k of keys) {
    let idx = text.indexOf(k)
    while (idx !== -1) {
      const endp = idx + k.length
      if (!taken.some(([ts, te]) => idx < te && ts < endp)) {
        out.push({ key: k, start: idx, hours: HOUR_UNITS[k] })
        taken.push([idx, endp])
      }
      idx = text.indexOf(k, idx + 1)
    }
  }
  // A1：显式排序键 —— length 降序 → position 升序 → declarationOrder 升序
  // A1：**匹配**用长度优先（见上方 keys 排序）；**最终排序**按文本位置（同位置再按词表顺序），
  //     不得用长度参与最终排序 —— 否则「十点到十一点」会被排成 [十一点, 十点]，候选集合改变。
  out.sort((a, b) => (a.start - b.start) || (declOrder.indexOf(a.key) - declOrder.indexOf(b.key)))
  return out
}

const dayStartMs = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
const HOUR_MS = 3600 * 1000
const DAY_MS = 24 * HOUR_MS

/**
 * 解析一个时间表达。
 * @returns {{
 *   raw:string, family:'W7'|'W8'|null, status:string, unsupportedFamily?:string,
 *   candidates: Array<{startMs:number,endMs:number}>,
 *   interval_constructible:boolean,
 *   boundary:{left:string,right:string}|null,
 *   precision:{left:string,right:string,aggregate:string}|null,
 *   normalized:boolean,
 *   n1:boolean|null, n4:boolean|null,
 *   notes:string[]
 * }}
 */
export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian', timezone = null } = {}) {
  const raw = String(text ?? '')
  const notes = []
  // G-C2：解析参考时刻**只取一次**，并在所有返回路径回显（不回读墙钟）
  const nowDate = now instanceof Date ? now : new Date(now == null ? Date.now() : now)
  const referenceNowMs = nowDate.getTime()
  const empty = (status, extra = {}) => ({
    raw, family: null, status, candidates: [],
    interval_constructible: false, boundary: null, precision: null, normalized: false,
    n1: null, n4: null, notes, referenceNowMs, ...extra,
  })

  if (!raw.trim()) return empty(WINDOW_STATUS.UNPARSABLE)

  // 先取钟点单元：含双钟点的复合表达（如「本周一凌晨零点到一点」）优先按 W7 处理，
  // 不得被其中的周词抢先判成 W5（否则会丢钟点信息）。
  const unitsEarly = extractHours(raw)

  // ── W5 周窗（切片 B）：本周 / 上周 / 下周（仅当不含双钟点时）
  const weekHit = unitsEarly.length === 2 ? null : raw.match(/(本周|这周|上周|下周)/)
  if (weekHit) {
    if (timezone === undefined || timezone === null || String(timezone).trim() === '') {
      notes.push('周窗必须绑定 timezone；未提供时不得伪造归一化结果（§8.1③ / §11.4）')
      return empty(WINDOW_STATUS.TIMEZONE_MISSING, { family: 'W5' })
    }
    if (!tzValid(timezone)) {
      notes.push(`timezone 非法：${timezone}`)
      return empty(WINDOW_STATUS.TIMEZONE_INVALID, { family: 'W5' })
    }
    const weeksAgo = weekHit[1] === '上周' ? 1 : (weekHit[1] === '下周' ? -1 : 0)
    const w = weekWindow(weeksAgo, { now: nowDate, timezone })
    // A3：周边界**由 strict 求解结果产出**；任一端不存在（DST 跳过整段边界）→ 该周窗不可构造
    if (w.startStrict.status === 'nonexistent' || w.endStrict.status === 'nonexistent') {
      notes.push('周边界落在该时区不存在的当地时刻 → 不生成伪造区间')
      return empty(WINDOW_STATUS.LOCAL_TIME_NONEXISTENT, { family: 'W5' })
    }
    // 歧义（fold）时取**较早解**，候选数不变；并在 notes 记录
    const useStartMs = w.startStrict.msList[0]
    const useEndMs = w.endStrict.msList[0]
    if (w.foldW === true) notes.push('周边界处于 DST 回拨歧义时刻 → 取较早解（候选数不变）')
    notes.push(
      `周窗「${weekHit[1]}」→ 周一 00:00 至下周一 00:00（左闭右开）`,
      `timezone=${timezone}；calendar_rule=${calendarRule}`,
      `实际长度 ${(useEndMs - useStartMs) / 3600000} 小时（不假定 168h；DST 周可能为 167/169）`,
    )
    return {
      raw, family: 'W5', status: WINDOW_STATUS.OK,
      candidates: [{ startMs: useStartMs, endMs: useEndMs, provenance: provenanceOf(useStartMs, useEndMs, timezone, w.foldW === true) }],
      interval_constructible: true,
      boundary: { left: useStartMs, right: useEndMs },
      precision: { left: 'date', right: 'date', aggregate: 'date' },
      referenceNowMs,   // §13.1：周展开后 precision=date
      normalized: true, n1: true, n4: true,
      timezone, calendarRule, hours: w.hours,
      notes,
    }
  }

  // ── W8 相对日（A-1：必须显式 timezone；按**当地日历**换算，非 UTC 日界）
  for (const [token, off] of Object.entries(DAY_OFFSETS)) {
    if (raw.includes(token)) {
      if (!tzOk(timezone)) return empty(tzStatus(timezone), { family: 'W8' })
      const p = zonedParts(referenceNowMs, timezone)
      const localDay = new Date(Date.UTC(p.y, p.m - 1, p.d) + off * DAY_MS)
      const y = localDay.getUTCFullYear(), mo = localDay.getUTCMonth() + 1, da = localDay.getUTCDate()
      const nextDay = new Date(Date.UTC(y, mo - 1, da) + DAY_MS)
      const s = localToUtcStrict(y, mo, da, 0, 0, timezone)
      const e = localToUtcStrict(nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate(), 0, 0, timezone)
      if (s.status !== 'ok' || e.status !== 'ok') {
        notes.push('当地日界在该时区不存在（DST 跳过整段边界）→ 不生成伪造区间')
        return empty(WINDOW_STATUS.LOCAL_TIME_NONEXISTENT, { family: 'W8' })
      }
      const startMs = s.msList[0], endMs = e.msList[0]
      const hours = (endMs - startMs) / 3600000
      notes.push(`相对日「${token}」→ 当地日界 00:00–次日 00:00（按 ${timezone} 日历换算）`, `实际长度 ${hours} 小时（DST 日可能为 23/25）`)
      return {
        raw, family: 'W8', status: WINDOW_STATUS.OK,
        candidates: [{ startMs, endMs, provenance: provenanceOf(startMs, endMs, timezone, s.status === 'ambiguous' || e.status === 'ambiguous') }],
        interval_constructible: true,
        boundary: { left: startMs, right: endMs },
        precision: { left: 'date', right: 'date', aggregate: 'date' },
      referenceNowMs,
        normalized: true, n1: true, n4: true,
        timezone, calendarRule, hours,
        notes,
      }
    }
  }

  // ── W7 双钟点（A-1：必须显式 timezone；按当地日历换算；DST 不存在/重复分别处理）
  const units = extractHours(raw)
  if (units.length === 2) {
    if (!tzOk(timezone)) return empty(tzStatus(timezone), { family: 'W7' })
    const [a, b] = units
    const lp = zonedParts(referenceNowMs, timezone)
    const cands = []
    const dstNotes = []
    let nonexistent = false
    for (const h1 of a.hours) {
      for (const h2 of b.hours) {
        if (!(h1 < h2)) continue
        const s = localToUtcStrict(lp.y, lp.m, lp.d, h1, 0, timezone)
        const e = localToUtcStrict(lp.y, lp.m, lp.d, h2, 0, timezone)
        if (s.status === 'nonexistent' || e.status === 'nonexistent') { nonexistent = true; continue }
        for (const sm of s.msList) for (const em of e.msList) {
          if (sm < em) {
            // G-C1：该候选是否来自 DST fold（端点求解结果为 ambiguous）
            const fold = s.status === 'ambiguous' || e.status === 'ambiguous'
            cands.push({ startMs: sm, endMs: em, provenance: provenanceOf(sm, em, timezone, fold) })
          }
        }
        if (s.status === 'ambiguous' || e.status === 'ambiguous') dstNotes.push(`当地 ${h1}:00–${h2}:00 在 DST 回拨处重复，保留多个候选`)
      }
    }
    if (nonexistent && cands.length === 0) {
      notes.push('所请求的当地钟点落在 DST 跳过区间，**不存在** → 不生成伪造区间')
      return empty(WINDOW_STATUS.LOCAL_TIME_NONEXISTENT, { family: 'W7' })
    }
    if (cands.length === 0) {
      notes.push('两个钟点无法构成同日 start<end 的组合')
      return empty(WINDOW_STATUS.NO_CANDIDATES, { family: 'W7' })
    }
    notes.push(...dstNotes)
    const ambiguousA = a.hours.length > 1
    const ambiguousB = b.hours.length > 1
    const n4 = !(ambiguousA || ambiguousB)   // daypart 消歧规则未定义 → 有歧义即 N4 不满足
    if (ambiguousA || ambiguousB) notes.push('钟点存在 AM/PM 二义，且 daypart→小时 的选定规则未定义 ⇒ N4 不满足')
    const n1 = cands.length === 1
    return {
      raw, family: 'W7', status: WINDOW_STATUS.OK,
      candidates: cands,
      interval_constructible: true,
      boundary: { left: cands[0].startMs, right: cands[cands.length - 1].endMs },
      precision: { left: 'hour', right: 'hour', aggregate: 'hour' },
      referenceNowMs,
      timezone, calendarRule,
      normalized: n1 && n4, n1, n4,
      notes,
    }
  }
  if (units.length === 1) {
    notes.push('单个钟点单元（瞬时点）：Q-72 未裁决 24:00 越界与单点语义 → 不实现')
    return empty(WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED, { family: 'W7', unsupportedFamily: 'W7-single-hour' })
  }
  if (units.length > 2) {
    notes.push(`识别到 ${units.length} 个钟点单元，多钟点算法未实现`)
    return empty(WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED, { family: 'W7', unsupportedFamily: 'W7-multi-hour' })
  }

  // ── 已识别但未实现的族
  for (const { family, re } of UNIMPLEMENTED_FAMILY_RES) {
    if (re.test(raw)) {
      notes.push(`表达式族 ${family} 未实现（不伪造区间）`)
      return empty(WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED, { family, unsupportedFamily: family })
    }
  }

  return empty(WINDOW_STATUS.UNPARSABLE)
}
