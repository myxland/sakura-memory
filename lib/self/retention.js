/** v35 记忆保留策略：只给计划，不自动删。事实与承诺永不候选。 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'retention.policy.v1'
const DAY = 86400000

export function getRetentionPolicy(db) {
  let raw = null
  try { raw = JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { raw = null }
  const p = raw && typeof raw === 'object' ? raw : {}
  return {
    coldAfterDays: Number.isFinite(Number(p.coldAfterDays)) ? Math.max(7, Math.min(365, Number(p.coldAfterDays))) : 90,
    keepImportantDays: Number.isFinite(Number(p.keepImportantDays)) ? Math.max(180, Math.min(3650, Number(p.keepImportantDays))) : 365,
    neverDeleteFacts: p.neverDeleteFacts !== false,
  }
}

export function setRetentionPolicy(db, patch = {}) {
  const cur = getRetentionPolicy(db)
  const next = {
    coldAfterDays: Number.isFinite(Number(patch.coldAfterDays)) ? Math.max(7, Math.min(365, Number(patch.coldAfterDays))) : cur.coldAfterDays,
    keepImportantDays: Number.isFinite(Number(patch.keepImportantDays)) ? Math.max(180, Math.min(3650, Number(patch.keepImportantDays))) : cur.keepImportantDays,
    neverDeleteFacts: patch.neverDeleteFacts === undefined ? cur.neverDeleteFacts : patch.neverDeleteFacts === true,
  }
  try { setMeta(db, KEY, JSON.stringify(next)); return { ok: true, policy: next } } catch (error) { return { ok: false, reason: error.message } }
}

export function planRetention(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const p = getRetentionPolicy(db)
  let rows = []
  try {
    rows = db.prepare("SELECT id, gist, importance, fact_key, COALESCE(last_recalled_at, created_at) AS seen, sensitivity FROM memories WHERE lifecycle = 'active'").all()
  } catch { rows = [] }
  const cold = []; const keep = []
  for (const r of rows) {
    if (p.neverDeleteFacts && r.fact_key) { keep.push({ ...r, reason: 'fact' }); continue }
    if (Number(r.importance) >= 0.7) { keep.push({ ...r, reason: 'important' }); continue }
    const seen = Date.parse(r.seen || '') || 0
    if (seen && now - seen > p.coldAfterDays * DAY) cold.push({ ...r, reason: 'cold' })
    else keep.push({ ...r, reason: 'recent' })
  }
  return { ok: true, at: new Date(now).toISOString(), policy: p, total: rows.length, cold, keep, coldCount: cold.length, keepCount: keep.length }
}
