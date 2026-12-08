/**
 * v70 风格演化：每天最多一次，每次最多动一个旋钮 ±1，样本 1–3 条。
 *
 * 单一真源：style_profiles + style_profile_history；本文件只记演化状态与日志。
 */
import { getMeta, setMeta } from '../db/db.js'
import { getStyleProfile, learnStyle, saveStyleProfile } from './style-store.js'
import { KNOB_LABELS, normalizeKnobs, styleDrift } from './style-profile.js'

const KEY = 'style.evolution.v1'

function state(mind) {
  try {
    const raw = getMeta(mind.db, KEY, 'null')
    const j = raw ? JSON.parse(raw) : null
    return { lastDate: '', count: 0, paused: false, pausedReason: '', log: [], ...(j && typeof j === 'object' ? j : {}) }
  } catch { return { lastDate: '', count: 0, paused: false, pausedReason: '', log: [] } }
}

function write(mind, s) {
  try { setMeta(mind.db, KEY, JSON.stringify(s)); return true } catch { return false }
}

const today = (nowMs) => new Date(nowMs).toISOString().slice(0, 10)
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()

function negativeFeedbackCount(mind) {
  try {
    const from = new Date(Date.now() - 7 * 86400_000).toISOString()
    const row = mind.db.prepare("SELECT COUNT(*) AS n FROM style_feedback WHERE created_at >= ? AND label != 'like'").get(from)
    return Number(row?.n ?? 0) || 0
  } catch { return 0 }
}

export function evolutionState(mind) {
  const s = state(mind)
  return { ...s, canEvolve: !s.paused && s.lastDate !== today(Date.now()), log: (s.log ?? []).slice(-20) }
}

export function pauseStyleEvolution(mind, reason = '') {
  const s = state(mind)
  write(mind, { ...s, paused: true, pausedReason: String(reason).slice(0, 200) })
  return { ok: true, paused: true, reason: String(reason) }
}

export function resumeStyleEvolution(mind) {
  const s = state(mind)
  write(mind, { ...s, paused: false, pausedReason: '' })
  return { ok: true, paused: false }
}

export function driftReport(mind) {
  const cur = getStyleProfile(mind)
  if (!cur) return { ok: false, reason: 'no_profile' }
  let first = cur
  try {
    const row = mind.db.prepare('SELECT profile_json FROM style_profile_history ORDER BY at ASC LIMIT 1').get()
    if (row) first = JSON.parse(row.profile_json)
  } catch { /* ignore */ }
  const score = styleDrift(first, cur)
  return { ok: true, score, level: score >= 0.5 ? 'high' : score >= 0.3 ? 'warn' : 'ok', fromVersion: first.version ?? 1, currentVersion: cur.version ?? 1 }
}

/**
 * @param {{knob?:string, step?:number, samples?:string[], reason?:string, nowMs?:number}} input
 */
export function evolveStyle(mind, { knob = '', step = 0, samples = [], reason = '', nowMs = Date.now() } = {}) {
  const s = state(mind)
  if (s.paused) return { ok: false, reason: 'paused', pausedReason: s.pausedReason }
  if (s.lastDate === today(nowMs)) return { ok: false, reason: 'already_today' }
  if (negativeFeedbackCount(mind) >= 3) return { ok: false, reason: 'negative_feedback' }
  const cur = getStyleProfile(mind)
  if (!cur) return { ok: false, reason: 'no_profile' }
  const k = String(knob ?? '')
  if (k && !KNOB_LABELS[k]) return { ok: false, reason: 'unknown_knob' }
  const delta = Number(step) === 0 ? 0 : Number(step) > 0 ? 1 : -1
  if (!k && !delta) return { ok: false, reason: 'no_change' }
  const cleanSamples = (Array.isArray(samples) ? samples : []).map(clean).filter((x) => x.length >= 3 && x.length <= 60 && !/https?:\/\//i.test(x)).slice(0, 3)
  if (!delta && !cleanSamples.length) return { ok: false, reason: 'no_change' }

  const before = { ...cur, knobs: normalizeKnobs(cur.knobs) }
  let next = before
  if (cleanSamples.length) {
    const learned = learnStyle(mind, { texts: cleanSamples, source: 'evolution', alpha: 0.1, nowMs })
    if (!learned.ok) return { ok: false, reason: learned.reason ?? 'learn_failed', drift: learned.drift }
    next = getStyleProfile(mind) ?? before
  }
  if (k && delta) {
    const knobs = normalizeKnobs(next.knobs, before.knobs)
    knobs[k] = Math.max(0, Math.min(10, Number(knobs[k] ?? 0) + delta))
    next = { ...next, knobs, version: Number(next.version ?? 1) + 1, updatedAt: new Date(nowMs).toISOString() }
    const saved = saveStyleProfile(mind, next)
    if (!saved.ok) return { ok: false, reason: saved.reason ?? 'save_failed' }
  }
  const log = [...(s.log ?? []), { at: new Date(nowMs).toISOString(), date: today(nowMs), knob: k, delta, samples: cleanSamples.length, reason: String(reason).slice(0, 200), fromVersion: before.version, toVersion: next.version }].slice(-50)
  write(mind, { ...s, lastDate: today(nowMs), count: Number(s.count ?? 0) + 1, log })
  return { ok: true, profile: next, drift: driftReport(mind), log: log.slice(-3) }
}
