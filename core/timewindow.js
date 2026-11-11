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
})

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
  { family: 'W5', re: /(本周|这周|上周|下周|上个星期|下个星期)/ },
  { family: 'W6', re: /(\d{4}\s*年)/ },
]

/** 按最长匹配取钟点单元（避免「十一点」被读成「一点」） */
function extractHours(text) {
  const keys = Object.keys(HOUR_UNITS).sort((a, b) => b.length - a.length)
  const taken = []
  const out = []
  for (const k of keys) {
    let idx = text.indexOf(k)
    while (idx !== -1) {
      const end = idx + k.length
      if (!taken.some(([s, e]) => idx < e && s < end)) {
        out.push({ key: k, start: idx, hours: HOUR_UNITS[k] })
        taken.push([idx, end])
      }
      idx = text.indexOf(k, idx + 1)
    }
  }
  return out.sort((a, b) => a.start - b.start)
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
export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian' } = {}) {
  const raw = String(text ?? '')
  const notes = []
  const empty = (status, extra = {}) => ({
    raw, family: null, status, candidates: [],
    interval_constructible: false, boundary: null, precision: null, normalized: false,
    n1: null, n4: null, notes, ...extra,
  })

  if (!raw.trim()) return empty(WINDOW_STATUS.UNPARSABLE)

  // ── W8 相对日（优先：短词、无歧义）
  for (const [token, off] of Object.entries(DAY_OFFSETS)) {
    if (raw.includes(token)) {
      const base = new Date(dayStartMs(now) + off * DAY_MS)
      const startMs = base.getTime()
      const endMs = startMs + DAY_MS
      const precision = { left: 'date', right: 'date', aggregate: 'date' }
      // 单候选 → N1 满足；相对日无 daypart 歧义 → N4 满足
      return {
        raw, family: 'W8', status: WINDOW_STATUS.OK,
        candidates: [{ startMs, endMs }],
        interval_constructible: true,
        boundary: { left: base.toISOString(), right: new Date(endMs).toISOString() },
        precision, normalized: true, n1: true, n4: true,
        notes: [`相对日「${token}」→ 当地日界 [00:00, 次日 00:00)`, `calendar_rule=${calendarRule}`],
      }
    }
  }

  // ── W7 双钟点
  const units = extractHours(raw)
  if (units.length === 2) {
    const [a, b] = units
    const base = dayStartMs(now)
    const cands = []
    for (const h1 of a.hours) {
      for (const h2 of b.hours) {
        if (h1 < h2) cands.push({ startMs: base + h1 * HOUR_MS, endMs: base + h2 * HOUR_MS })
      }
    }
    if (cands.length === 0) {
      notes.push('两个钟点无法构成同日 start<end 的组合')
      return empty(WINDOW_STATUS.NO_CANDIDATES, { family: 'W7' })
    }
    const ambiguousA = a.hours.length > 1
    const ambiguousB = b.hours.length > 1
    const n4 = !(ambiguousA || ambiguousB)   // daypart 消歧规则未定义 → 有歧义即 N4 不满足
    if (ambiguousA || ambiguousB) notes.push('钟点存在 AM/PM 二义，且 daypart→小时 的选定规则未定义 ⇒ N4 不满足')
    const n1 = cands.length === 1
    return {
      raw, family: 'W7', status: WINDOW_STATUS.OK,
      candidates: cands,
      interval_constructible: true,
      boundary: { left: new Date(cands[0].startMs).toISOString(), right: new Date(cands[cands.length - 1].endMs).toISOString() },
      precision: { left: 'hour', right: 'hour', aggregate: 'hour' },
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
