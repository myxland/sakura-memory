/**
 * v70 贴吧回帖限制：每轮 / 每日 / 间隔 / 去重。
 *
 * 复用 channel_reviews（审核发送记录）与 channels_outbox，不新建发送状态。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'tieba.limits.v1'
export const DEFAULT_TIEBA_LIMITS = Object.freeze({ perRound: 1, perDay: 6, gapSec: 45, dedupeDays: 7 })

export function readTiebaLimits(db) {
  try {
    const raw = getMeta(db, KEY, 'null')
    const j = raw ? JSON.parse(raw) : null
    return { ...DEFAULT_TIEBA_LIMITS, ...(j && typeof j === 'object' ? j : {}) }
  } catch { return { ...DEFAULT_TIEBA_LIMITS } }
}

export function setTiebaLimits(db, patch = {}) {
  const cur = readTiebaLimits(db)
  const next = {
    perRound: Math.max(1, Math.min(5, Number(patch.perRound ?? cur.perRound) || 1)),
    perDay: Math.max(1, Math.min(50, Number(patch.perDay ?? cur.perDay) || 6)),
    gapSec: Math.max(10, Math.min(3600, Number(patch.gapSec ?? cur.gapSec) || 45)),
    dedupeDays: Math.max(1, Math.min(30, Number(patch.dedupeDays ?? cur.dedupeDays) || 7)),
  }
  try { setMeta(db, KEY, JSON.stringify(next)); return { ok: true, limits: next } } catch (error) { return { ok: false, reason: error.message } }
}

/**
 * @returns {{ok:boolean, reason?:string, limits:object, counts?:object}}
 */
export function checkTiebaReply(db, { text = '', nowMs = Date.now() } = {}) {
  const limits = readTiebaLimits(db)
  const body = String(text ?? '').trim()
  if (!body) return { ok: false, reason: 'empty_text', limits }
  if (/https?:\/\//i.test(body)) return { ok: false, reason: 'link', limits }
  let rows = []
  try {
    rows = db.prepare("SELECT text, created_at, sent_at, status FROM channel_reviews WHERE channel = 'tieba'").all()
  } catch { rows = [] }
  const day = 24 * 3600_000
  const sent = (r) => Date.parse(String(r.sent_at ?? r.created_at ?? '')) || 0
  const today = rows.filter((r) => ['sent', 'approved'].includes(String(r.status)) && nowMs - sent(r) < day)
  const round = today.filter((r) => nowMs - sent(r) < 10 * 60_000)
  const last = today.reduce((m, r) => Math.max(m, sent(r)), 0)
  const dupFrom = nowMs - limits.dedupeDays * day
  const dup = rows.some((r) => String(r.text ?? '') === body && sent(r) >= dupFrom)
  if (round.length >= limits.perRound) return { ok: false, reason: 'per_round', limits, counts: { round: round.length, day: today.length } }
  if (today.length >= limits.perDay) return { ok: false, reason: 'per_day', limits, counts: { round: round.length, day: today.length } }
  if (last && nowMs - last < limits.gapSec * 1000) return { ok: false, reason: 'gap', limits, counts: { round: round.length, day: today.length, waitMs: limits.gapSec * 1000 - (nowMs - last) } }
  if (dup) return { ok: false, reason: 'duplicate', limits, counts: { round: round.length, day: today.length } }
  return { ok: true, limits, counts: { round: round.length, day: today.length } }
}
