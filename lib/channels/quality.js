/** v41 外发质量检查：长度/问句/舞台动作/重复。 */
import { detectFabrication } from './fabrication.js'

export function assessReply(text = '') {
  const t = String(text ?? '').trim()
  const issues = []
  if (t.length < 2) issues.push('too_short')
  if (t.length > 500) issues.push('too_long')
  const fab = detectFabrication(t)
  if (fab.risk) issues.push('stage_direction')
  const questions = (t.match(/[？?]/g) ?? []).length
  if (questions > 2) issues.push('too_many_questions')
  if (/(作为.{0,6}(AI|助手|模型)|我是一个.{0,6}(AI|助手|模型))/u.test(t)) issues.push('assistant_voice')
  return { ok: issues.length === 0, issues, length: t.length, questions, fabrication: fab }
}
