/** v41 编造/舞台动作检测：不自动改写，只给风险信号。 */
const ACTION = /(微微|轻轻|悄悄|缓缓|笑了笑|笑了一下|皱眉|叹气|愣了一下|顿了顿|低下头|抬起头|咬了咬|眨了眨眼)/u
const BRACKET = /[（(][^）)]{1,40}[）)]/u
const STAR = /\*[^*]{1,40}\*/u

export function detectFabrication(text = '') {
  const t = String(text)
  const reasons = []
  if (BRACKET.test(t)) reasons.push('bracket_action')
  if (STAR.test(t)) reasons.push('star_action')
  if (ACTION.test(t)) reasons.push('action_verb')
  return { risk: reasons.length > 0, reasons }
}
