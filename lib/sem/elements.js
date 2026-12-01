/** v47 六元素结构化检索：章节/人物/地点/事件/情绪/物品。 */
const SEP = /\s*[·|]\s*/u
const SLOTS = ['chapter', 'person', 'place', 'event', 'emotion', 'object']

export function normalizeChapter(value = '') {
  return String(value ?? '').replace(/[「」『』]/g, '').replace(/\s+/g, ' ').replace(/：.*$/, '').trim()
}

export function parseSixElements(stmt = '') {
  const parts = String(stmt ?? '').split(SEP).map((x) => x.trim()).filter(Boolean)
  const out = {}
  for (let i = 0; i < SLOTS.length; i += 1) out[SLOTS[i]] = parts[i] ?? ''
  return { ...out, parts, complete: parts.length >= 6 }
}

/** 查询优先章节+人物+地点+事件；情绪/物品只做核对，不塞进检索词。 */
export function buildSixElementQuery(stmt = '') {
  const e = parseSixElements(stmt)
  return [normalizeChapter(e.chapter), e.person, e.place, e.event].filter(Boolean).join(' ')
}

export function scoreElementOverlap(elements = {}, text = '') {
  const t = String(text ?? '')
  const hit = {}
  for (const k of SLOTS) hit[k] = elements[k] ? t.includes(elements[k]) : false
  const needed = SLOTS.filter((k) => k !== 'emotion' && k !== 'object' && elements[k])
  const ok = needed.length > 0 && needed.every((k) => hit[k])
  return { ok, hit, matched: needed.filter((k) => hit[k]).length, needed: needed.length }
}
