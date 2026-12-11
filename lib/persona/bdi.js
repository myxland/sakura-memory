/** MS-11：BDI 摘要（信念/需要/意图）；只做提示，不诊断、不写事实。 */
import { listPersonBeliefs } from '../self/beliefs.js'
import { needsState } from '../self/needs.js'

export function bdiBrief(db, { personId = null, nowMs, limit = 2 } = {}) {
  const pid = String(personId ?? '')
  if (!pid) return { ok: true, text: '', beliefs: [], needs: [], intentions: [] }
  const beliefs = listPersonBeliefs(db, pid, { limit }).map((x) => ({ topic: x.topic, belief: x.belief, confidence: Number(x.confidence), refs: (() => { try { return JSON.parse(x.evidence_refs || '[]') } catch { return [] } })() })).filter((x) => x.refs.length)
  const needs = Object.entries(needsState(db, { nowMs }).needs ?? {}).map(([k, v]) => ({ key: k, value: v.value, label: v.label }))
  let intentions = []
  try { intentions = db.prepare("SELECT id,text,due_at FROM promises WHERE person_id = ? AND state = 'open' ORDER BY created_at DESC LIMIT ?").all(pid, Math.max(1, Math.min(5, Number(limit) || 2))).map((x) => ({ text: x.text, ref: 'promise:' + x.id })) } catch { intentions = [] }
  const parts = []
  if (beliefs.length) parts.push('她猜：' + beliefs.map((x) => x.belief).join('；'))
  if (intentions.length) parts.push('还没做：' + intentions.map((x) => x.text).join('；'))
  const low = needs.filter((x) => x.value < 0.3).slice(0, 2)
  if (low.length) parts.push('她自己需要：' + low.map((x) => x.label).join('、'))
  return { ok: true, text: parts.join('｜'), beliefs, needs, intentions, epistemic: 'inferred' }
}
