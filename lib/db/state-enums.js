/** 已知状态枚举（只列代码里已有唯一真源的域）。 */
export const STATE_ENUMS = Object.freeze({
  'memories.lifecycle': Object.freeze(['active', 'dormant', 'archived', 'withdrawn', 'deleted']),
  'memories.review': Object.freeze(['none', 'quarantined', 'approved', 'rejected']),
  'memories.epistemic_status': Object.freeze(['observed', 'confirmed', 'inferred', 'hypothesis', 'disputed', 'retracted']),
  'candidate_queue.state': Object.freeze(['pending', 'committed', 'failed', 'rejected']),
  'promises.state': Object.freeze(['open', 'kept', 'broken', 'dropped']),
  'person_facts.status': Object.freeze(['current', 'superseded', 'deleted']),
  'person_lessons.status': Object.freeze(['active', 'retired']),
  'self_claims.kind': Object.freeze(['utterance', 'revise', 'rule', 'scar']),
  'ops.state': Object.freeze(['pending', 'persisted', 'failed']),
  'side_effect_ops.state': Object.freeze(['intent', 'did', 'failed']),
  'identity_imports.status': Object.freeze(['pending', 'approved', 'rejected']),
  'interests.status': Object.freeze(['candidate', 'active', 'retired']),
  'learning_candidates.status': Object.freeze(['quarantined', 'stable', 'promoted', 'rejected']),
  'learning_candidates.kind': Object.freeze(['topic', 'fact']),
  'learning_candidate_sources.kind': Object.freeze(['topic', 'fact']),
  'ops.kind': Object.freeze(['utterance', 'evidence_link', 'revise', 'refusal', 'scar_candidate', 'rule_proposed', 'user_correction', 'system_audit']),
  'quarantine.status': Object.freeze(['pending', 'approved', 'rejected']),
  'self_claims.status': Object.freeze(['active', 'retired']),
  'habits.kind': Object.freeze(['time', 'topic']),
})

export function auditStateValues(db, map = STATE_ENUMS) {
  const unknown = []
  for (const [key, allowed] of Object.entries(map)) {
    const [table, column] = key.split('.')
    try {
      const rows = db.prepare(`SELECT DISTINCT ${column} AS v FROM ${table} WHERE ${column} IS NOT NULL`).all()
      for (const r of rows) if (!allowed.includes(String(r.v))) unknown.push({ table, column, value: String(r.v), allowed: [...allowed] })
    } catch { /* table/column absent in this schema */ }
  }
  return { ok: unknown.length === 0, unknown, domains: Object.keys(map).length }
}
