/** 关系自动演进：按人物关联记忆数，单次最多 +0.05；只提计划/应用，不自己决定是否启用。 */
import { applyRelationEvent } from './relations.js'

export function planRelationAuto({ relations = [], counts = [], history = [], nowMs, monthlyBudget = 0.5 } = {}) {
  const cutoff = (Number.isFinite(nowMs) ? nowMs : Date.now()) - 30 * 86400000
  const used = (history ?? []).filter((x) => Date.parse(x.at || '') >= cutoff).reduce((n, x) => n + Math.abs(Number(x.to ?? 0) - Number(x.from ?? 0)), 0)
  const remaining = Math.max(0, monthlyBudget - used)
  const byPerson = new Map((counts ?? []).map((x) => [String(x.person_id), Number(x.c) || 0]))
  const proposals = []
  const next = relations.map((r) => {
    const n = byPerson.get(String(r.subject_ref)) ?? 0
    const delta = Math.min(0.05, n * 0.005, remaining)
    if (delta <= 0) return r
    const ev = applyRelationEvent(r, { delta, evidence: 'auto:linked_memories=' + n, nowMs })
    if (!ev.ok || Number(ev.changed ?? 0) <= 0) return r
    proposals.push({ subject_ref: r.subject_ref, label: r.label, from: Number(r.strength ?? 0), to: Number(ev.relation.strength ?? 0), delta: ev.changed, linked: n })
    return ev.relation
  })
  return { next, proposals }
}

export function applyRelationAuto({ relations = [], history = [], proposals = [], nowMs } = {}) {
  if (!proposals.length) return { relations, history }
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  const add = proposals.map((x) => ({ at, subject_ref: x.subject_ref, label: x.label, from: x.from, to: x.to, evidence: 'auto:linked_memories=' + x.linked }))
  return { relations, history: [...(history ?? []), ...add].slice(-200) }
}

export function rollbackRelationAuto({ relations = [], history = [], subjectRef, nowMs } = {}) {
  const ref = String(subjectRef ?? '')
  if (!ref) return { ok: false, reason: 'missing_subject' }
  const last = [...(history ?? [])].reverse().find((x) => String(x.subject_ref) === ref && String(x.evidence ?? '').startsWith('auto:'))
  if (!last) return { ok: false, reason: 'no_auto_change' }
  const next = relations.map((r) => String(r.subject_ref) === ref ? { ...r, strength: Math.max(0, Math.min(1, Number(last.from))), updated_at: new Date(nowMs ?? Date.now()).toISOString() } : r)
  const rollback = { at: new Date(nowMs ?? Date.now()).toISOString(), subject_ref: ref, label: last.label, from: Number(last.to), to: Number(last.from), evidence: 'rollback:auto' }
  return { ok: true, relations: next, history: [...(history ?? []), rollback].slice(-200), reverted: last }
}
