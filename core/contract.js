/**
 * 调用契约归一化（I0）：**纯函数**，只做输入规范化，不做任何业务判断。
 *
 * 职责边界（人类裁决 2026-11-11）：
 *   允许 —— 结构检查 / 类型与值域检查 / 新旧路径兼容 / 冲突检测 / 缺失状态标记
 *   禁止 —— 判断规则是否依赖某字段、推导三态、改写原因码、替 evaluateRefRaw 决策
 */
export const COMPLETENESS_VALUES = ['complete', 'partial', 'unknown']
export const SUPPORTED_CALENDAR_RULES = ['gregorian']

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)

function tzValid(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0)); return true } catch { return false }
}

/**
 * I3：从调用上下文提取**会话级**输入。只产 `context`，**不产 `evidence`**
 * —— 证据级完整性由每条引用自身解析（不得批次广播）。
 */
export function buildContractOpts(ctx = {}) {
  const c = isObj(ctx) ? ctx : {}
  return {
    context: {
      timezone: c.timezone ?? undefined,
      calendarRule: c.calendarRule ?? c.calendar_rule ?? undefined,
    },
  }
}

/**
 * @returns {{
 *   timezone:{status:'ok'|'missing'|'invalid',value:string|null},
 *   calendarRule:{status:'ok'|'missing'|'unsupported',value:'gregorian'|null,source:'explicit'|'default'|null},
 *   completeness:{status:'ok'|'missing'|'invalid',value:'complete'|'partial'|'unknown'|null},
 *   deprecatedInput:string|null,
 *   conflicts:string[]
 * }}
 */
export function normalizeContract(opts = {}) {
  const o = isObj(opts) ? opts : {}
  const conflicts = []
  let deprecatedInput = null

  // ── timezone（会话级）
  const ctx = isObj(o.context) ? o.context : null
  const rawTz = ctx?.timezone
  let timezone
  if (rawTz === undefined || rawTz === null || String(rawTz).trim() === '') timezone = { status: 'missing', value: null }
  else if (!tzValid(rawTz)) timezone = { status: 'invalid', value: null }
  else timezone = { status: 'ok', value: String(rawTz) }

  // ── calendarRule（缺省用明确规定的 gregorian，但必须标出来源）
  const rawCal = ctx?.calendarRule
  let calendarRule
  if (rawCal === undefined || rawCal === null || String(rawCal).trim() === '') {
    calendarRule = { status: 'missing', value: 'gregorian', source: 'default' }
  } else if (!SUPPORTED_CALENDAR_RULES.includes(String(rawCal))) {
    calendarRule = { status: 'unsupported', value: null, source: 'explicit' }
  } else {
    calendarRule = { status: 'ok', value: String(rawCal), source: 'explicit' }
  }

  // ── contentCompleteness（证据级；新旧两条路径）
  const ev = isObj(o.evidence) ? o.evidence : null
  const newVal = ev?.contentCompleteness
  const oldVal = o.contentCompleteness
  const hasNew = newVal !== undefined && newVal !== null
  const hasOld = oldVal !== undefined && oldVal !== null

  let completeness
  if (hasNew && hasOld) {
    if (String(newVal) === String(oldVal)) { deprecatedInput = 'contentCompleteness@top'; completeness = finish(newVal) }
    else { conflicts.push('content_completeness_conflict'); completeness = { status: 'invalid', value: null } }
  } else if (hasNew) completeness = finish(newVal)
  else if (hasOld) { deprecatedInput = 'contentCompleteness@top'; completeness = finish(oldVal) }
  else completeness = { status: 'missing', value: null }

  function finish(v) {
    const s = String(v)
    return COMPLETENESS_VALUES.includes(s) ? { status: 'ok', value: s } : { status: 'invalid', value: null }
  }

  return { timezone, calendarRule, completeness, deprecatedInput, conflicts }
}
