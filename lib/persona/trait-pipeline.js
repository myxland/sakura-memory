/** P-02 特质形成管线：证据 → 候选 → 准入校验 → 小步漂移 → 复核记录。 */
import { getMeta, setMeta } from '../db/db.js'
import { driftTrait, validateAdmission } from './traits.js'
import { ulid } from '../util/ids.js'

const KEY = 'trait.candidates.v1'
const MAX = 50
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function load(db) {
  try { const x = JSON.parse(getMeta(db, KEY, '[]') ?? '[]'); return Array.isArray(x) ? x : [] } catch { return [] }
}
function save(db, list) { setMeta(db, KEY, JSON.stringify(list.slice(0, MAX))) }

export function proposeTraitChange(db, { dim, delta, reason, evidence = [], nowMs } = {}) {
  const d = String(dim ?? '')
  const n = Number(delta)
  if (!d || !Number.isFinite(n) || n === 0) return { ok: false, reason: 'invalid_change' }
  if (!String(reason ?? '').trim()) return { ok: false, reason: 'missing_reason' }
  if (!Array.isArray(evidence) || evidence.length === 0) return { ok: false, reason: 'no_evidence' }
  const row = db.prepare('SELECT admission_json FROM traits WHERE dim = ?').get(d)
  if (!row) return { ok: false, reason: 'unknown_dim' }
  let admission = null
  try { admission = row.admission_json ? JSON.parse(row.admission_json) : null } catch { admission = null }
  const gate = validateAdmission(admission)
  if (!gate.ok) return { ok: false, reason: 'incomplete_admission', missing: gate.missing }
  const list = load(db)
  const item = { id: 'tc_' + ulid(nowMs), dim: d, delta: n, reason: String(reason).slice(0, 200), evidence: evidence.slice(0, 3), status: 'pending', at: nowIso(nowMs) }
  list.unshift(item)
  save(db, list)
  return { ok: true, id: item.id, candidate: item }
}

export function listTraitCandidates(db, { status = null, limit = 20 } = {}) {
  const list = load(db)
  return (status ? list.filter((x) => x.status === status) : list).slice(0, Math.max(1, Math.min(100, Number(limit) || 20)))
}

export function commitTraitCandidate(db, { id, nowMs } = {}) {
  const list = load(db)
  const i = list.findIndex((x) => x.id === String(id ?? ''))
  if (i < 0) return { ok: false, reason: 'not_found' }
  const c = list[i]
  if (c.status !== 'pending') return { ok: false, reason: `already_${c.status}` }
  const r = driftTrait(db, { dim: c.dim, delta: c.delta, reason: c.reason, evidence: JSON.stringify(c.evidence), nowMs })
  list[i] = { ...c, status: r.ok ? 'committed' : 'failed', reviewed_at: nowIso(nowMs), error: r.ok ? null : r.reason, from: r.ok ? r.from : null, to: r.ok ? r.to : null }
  save(db, list)
  return r.ok ? { ok: true, from: r.from, to: r.to, candidate: list[i] } : { ok: false, reason: r.reason, candidate: list[i] }
}

/** 更新候选状态/关联信息（成长编排把候选转成自我变更提案时用）。 */
export function updateTraitCandidate(db, { id, status, proposalId = null, error = null, nowMs } = {}) {
  const list = load(db)
  const i = list.findIndex((x) => x.id === String(id ?? ''))
  if (i < 0) return { ok: false, reason: 'not_found' }
  const next = { ...list[i] }
  if (status) next.status = String(status).slice(0, 40)
  if (proposalId) next.proposalId = String(proposalId).slice(0, 80)
  if (error !== undefined) next.error = error == null ? null : String(error).slice(0, 200)
  next.updated_at = nowIso(nowMs)
  list[i] = next
  save(db, list)
  return { ok: true, candidate: next }
}
