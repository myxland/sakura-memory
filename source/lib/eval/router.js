/** v41 评测路由器：只决定本轮是否启用“情绪命名/正常化”局部策略。 */
const SELF_DOUBT = /(自卑|不够好|没有优点|比不上|内耗|不够优秀|没人喜欢|哪里不好|没什么特别|不够别人|配不上|不值得|我是不是很差)/u
const CHOICE_BURDEN = /(都想抓|都想.*要).{0,120}(不敢舍弃|负担感)|(不敢舍弃|负担感).{0,120}(都想抓|都想.*要)/u
const FAMILY_BOUNDARY = /(父母|爸妈).{0,160}(反感|住校|离开|更年期)|(反感|住校|离开|更年期).{0,160}(父母|爸妈)/u

export function routeReply(userText = '') {
  const t = String(userText)
  const reasons = []
  const selfHits = (t.match(SELF_DOUBT) ?? []).length
  if (selfHits >= 2) reasons.push('self_doubt')
  if (CHOICE_BURDEN.test(t)) reasons.push('choice_burden')
  if (FAMILY_BOUNDARY.test(t)) reasons.push('family_boundary')
  return {
    policy: reasons.length ? 'emotion_naming' : 'normal',
    reasons,
  }
}
