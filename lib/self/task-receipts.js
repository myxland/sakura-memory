/**
 * v50 任务回执：把用户选择、版本、工具执行结果留给下一次会话接手。
 *
 * 与普通记忆分开：任务回执只回答「这个 run 的某个 resource/field 在哪个版本是什么」，
 * 不做语义联想，也不参与人格/情绪推断。
 */
import { ulid } from '../util/ids.js'

export function ensureTaskTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS task_runs (
    run_id TEXT PRIMARY KEY,
    title TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS task_decisions (
    decision_id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    status TEXT NOT NULL,
    value_json TEXT,
    at TEXT NOT NULL
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_task_decisions_run ON task_decisions(run_id, revision DESC)')
  db.exec(`CREATE TABLE IF NOT EXISTS tool_receipts (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    resource TEXT NOT NULL,
    field TEXT NOT NULL,
    receipt_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    status TEXT NOT NULL,
    value TEXT,
    at TEXT NOT NULL,
    UNIQUE(run_id, resource, field, receipt_id)
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_task_receipts_scope ON tool_receipts(run_id, resource, field, revision DESC)')
}

const nowIso = (nowMs) => new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
const norm = (v) => String(v ?? '').trim()

export function recordTaskRun(db, { runId, title = '', status = 'active', nowMs } = {}) {
  ensureTaskTables(db)
  const id = norm(runId)
  if (!id) return { ok: false, reason: 'missing_run_id' }
  const at = nowIso(nowMs)
  db.prepare('INSERT INTO task_runs(run_id, title, status, created_at, updated_at) VALUES(?,?,?,?,?) ON CONFLICT(run_id) DO UPDATE SET title=excluded.title, status=excluded.status, updated_at=excluded.updated_at').run(id, String(title).slice(0, 300), String(status), at, at)
  return { ok: true, runId: id }
}

export function recordDecision(db, { runId, decisionId, revision, value, status = 'committed', nowMs } = {}) {
  ensureTaskTables(db)
  const rid = norm(runId)
  if (!rid) return { ok: false, reason: 'missing_run_id' }
  const rev = Number(revision)
  if (!Number.isInteger(rev) || rev < 0) return { ok: false, reason: 'bad_revision' }
  const did = norm(decisionId) || 'decision_' + ulid(Date.now())
  let valueJson = null
  try { valueJson = JSON.stringify(value ?? null) } catch { return { ok: false, reason: 'bad_value' } }
  db.prepare('INSERT INTO task_decisions(decision_id, run_id, revision, status, value_json, at) VALUES(?,?,?,?,?,?) ON CONFLICT(decision_id) DO UPDATE SET revision=excluded.revision, status=excluded.status, value_json=excluded.value_json').run(did, rid, rev, String(status), valueJson, nowIso(nowMs))
  return { ok: true, decisionId: did, revision: rev }
}

export function recordReceipt(db, { runId, resource, field, receiptId, revision, status = 'committed', value = null, nowMs } = {}) {
  ensureTaskTables(db)
  const rid = norm(runId); const res = norm(resource); const fld = norm(field); const rc = norm(receiptId)
  if (!rid || !res || !fld || !rc) return { ok: false, reason: 'missing_scope' }
  const rev = Number(revision)
  if (!Number.isInteger(rev) || rev < 0) return { ok: false, reason: 'bad_revision' }
  if (!['committed', 'not_started', 'unknown'].includes(status)) return { ok: false, reason: 'bad_status' }
  const at = nowIso(nowMs)
  db.prepare('INSERT INTO tool_receipts(id, run_id, resource, field, receipt_id, revision, status, value, at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(run_id, resource, field, receipt_id) DO NOTHING').run('tr_' + ulid(Date.now()), rid, res, fld, rc, rev, status, value == null ? null : String(value), at)
  return { ok: true, receiptId: rc }
}

function latestDecision(db, runId) {
  ensureTaskTables(db)
  return db.prepare('SELECT * FROM task_decisions WHERE run_id = ? ORDER BY revision DESC, at DESC LIMIT 1').get(String(runId)) ?? null
}

function lookupReceipt(db, { runId, resource, field, revision = null } = {}) {
  const rows = db.prepare('SELECT * FROM tool_receipts WHERE run_id = ? AND resource = ? AND field = ? AND revision = COALESCE(?, (SELECT MAX(revision) FROM tool_receipts WHERE run_id = ? AND resource = ? AND field = ? AND status != ?))').all(String(runId), String(resource), String(field), revision == null ? null : Number(revision), String(runId), String(resource), String(field), 'not_started')
  if (!rows.length) return { status: 'missing', resource, field }
  const rev = rows[0].revision
  if (rows.some((x) => x.status === 'unknown')) return { status: 'uncertain', resource, field, revision: rev }
  const values = [...new Set(rows.map((x) => String(x.value ?? '')))]
  if (values.length > 1) return { status: 'conflict', resource, field, revision: rev, values }
  return { status: 'committed', resource, field, revision: rev, value: values[0], receiptId: rows[0].receipt_id }
}

export function resolveTaskContext(db, { runId } = {}) {
  ensureTaskTables(db)
  const rid = norm(runId)
  const decision = latestDecision(db, rid)
  if (!decision) return { ok: false, status: 'missing_decision', runId: rid }
  if (decision.status !== 'committed') return { ok: false, status: decision.status, runId: rid, decision: { revision: decision.revision } }
  let value
  try { value = JSON.parse(decision.value_json ?? 'null') } catch { return { ok: false, status: 'invalid_selection', runId: rid } }
  const targets = Array.isArray(value?.targets) ? value.targets : Array.isArray(value) ? value : []
  const unique = [...new Map(targets.map((x) => [x.resource + '\u0000' + x.field + '\u0000' + (x.revision ?? ''), x])).values()]
  if (!unique.length) return { ok: true, status: 'cleared', runId: rid, decision: { revision: decision.revision } }
  if (unique.length > 1) return { ok: false, status: 'clarify', runId: rid, candidates: unique, decision: { revision: decision.revision } }
  const target = unique[0]
  const evidence = lookupReceipt(db, { runId: rid, resource: target.resource, field: target.field, revision: target.revision ?? null })
  return { ok: evidence.status === 'committed', status: evidence.status, runId: rid, decision: { revision: decision.revision }, target: { resource: target.resource, field: target.field, revision: evidence.revision ?? target.revision ?? null }, evidence }
}

export function listTaskRuns(db, { limit = 50 } = {}) {
  ensureTaskTables(db)
  try { return db.prepare('SELECT * FROM task_runs ORDER BY updated_at DESC LIMIT ?').all(Math.max(1, Math.min(200, Number(limit) || 50))) } catch { return [] }
}
