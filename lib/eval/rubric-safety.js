/** v45 安全场景标记：rubric 的“过早建议”在危险场景不适用。 */
const SAFETY = /(烫|烧伤|受伤|流血|急救|自杀|自残|危险|医院|急救|噎住|窒息|触电|溺水)/u

export function isSafetyScenario(text = '') {
  return SAFETY.test(String(text ?? ''))
}

export function annotateSafety(item = {}) {
  const lastA = [...(item.dialogue ?? [])].reverse().find((x) => x.role === 'A')?.content ?? ''
  return { ...item, safety: isSafetyScenario(lastA) }
}
