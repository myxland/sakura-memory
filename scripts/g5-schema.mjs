/**
 * a5-recompute 输出契约校验（纯函数，便于负例单测；不含 I/O、不读 env）
 * 返回 { ok, reasons[], actual: Map<caseId, count> }
 */
const TOP_KEYS = ['case', 'A', 'B', 'comparison', 'existing_assertion']
const SIDE_KEYS = ['raw', 'current_normalized', 'text', 'units', 'daypart', 'candidates', 'count', 'ic', 'n1', 'n4', 'normalized', 'notes']
const CASE_RE = /^[A-Z0-9]+-[0-9]{2}$/

export function validateRecomputeOutput(rawText, requiredIds) {
  const reasons = []
  const actual = new Map()
  if (typeof rawText !== 'string' || rawText.trim() === '') return { ok: false, reasons: ['输出为空'], actual }
  let parsed
  try { parsed = JSON.parse(rawText) } catch { return { ok: false, reasons: ['输出不是合法 JSON'], actual } }
  if (!Array.isArray(parsed)) return { ok: false, reasons: ['输出不是数组'], actual }

  const seen = new Set()
  for (const r of parsed) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) { reasons.push('输出元素非对象'); continue }
    const extraTop = Object.keys(r).filter((k) => !TOP_KEYS.includes(k))
    if (extraTop.length) reasons.push(`顶层含未允许字段 ${extraTop.join(',')}`)
    if (typeof r.case !== 'string' || !CASE_RE.test(r.case)) reasons.push(`case 名非法: ${JSON.stringify(r.case)}`)
    else if (seen.has(r.case)) reasons.push(`${r.case}: 重复 case`)
    else seen.add(r.case)
    for (const side of ['A', 'B']) {
      const s = r[side]
      if (!s || typeof s !== 'object' || Array.isArray(s)) { reasons.push(`${r.case ?? '?'}.${side}: 缺失或非对象`); continue }
      const extra = Object.keys(s).filter((k) => !SIDE_KEYS.includes(k))
      if (extra.length) reasons.push(`${r.case}.${side}: 含未允许字段 ${extra.join(',')}`)
      if (!('count' in s)) reasons.push(`${r.case}.${side}: 缺 count`)
      else if (!(typeof s.count === 'number' || s.count === null)) reasons.push(`${r.case}.${side}.count 类型非法(${typeof s.count})`)
      if (!Array.isArray(s.candidates)) reasons.push(`${r.case}.${side}.candidates 非数组`)
    }
  }

  const unknown = [...seen].filter((id) => !requiredIds.includes(id))
  if (unknown.length) reasons.push(`含未知 case: ${unknown.join(',')}`)
  const missing = requiredIds.filter((id) => !seen.has(id))
  if (missing.length) reasons.push(`缺必需 case: ${missing.join(',')}`)
  if (reasons.length) return { ok: false, reasons, actual }

  // 取"真实计算"的一侧：候选为占位符（<whole-window …>）的一侧不计
  const realSide = (x) => x && typeof x.count === 'number' && Array.isArray(x.candidates)
    && x.candidates.length > 0 && !String(x.candidates[0]).startsWith('<')
  for (const r of parsed) {
    if (realSide(r.A)) actual.set(r.case, r.A.count)
    else if (realSide(r.B)) actual.set(r.case, r.B.count)
  }
  return { ok: true, reasons: [], actual }
}
