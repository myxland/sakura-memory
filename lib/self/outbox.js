/**
 * 投递队列：把"她要说的话"排出来，看得到待发/已发/失败。
 * 插件不真正发送；发送由宿主/适配层执行。
 */
import { getMeta, setMeta } from '../db/db.js'
import { deliveryPlan } from './delivery.js'

const KEY = 'outbox.v1'

export function listOutbox(db) {
  try { const v = JSON.parse(getMeta(db, KEY, '[]') ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}

export function addOutbox(db, { text, mood = '', hour = null, nowMs } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const plan = deliveryPlan(t, { mood, hour, nowMs: at })
  const item = {
    id: 'ob_' + at.toString(36),
    text: t.slice(0, 500),
    chunks: (plan.chunks ?? []).slice(0, 3).map((c) => String(c.text ?? c).slice(0, 200)),
    delayMs: Number(plan.delayMs ?? 0),
    status: 'queued',
    at: new Date(at).toISOString(),
  }
  const all = listOutbox(db)
  all.unshift(item)
  try { setMeta(db, KEY, JSON.stringify(all.slice(0, 50))); return { ok: true, item } } catch (error) { return { ok: false, reason: error.message } }
}

export function setOutboxStatus(db, { id, status = 'sent', nowMs } = {}) {
  if (!['queued', 'sent', 'failed', 'blocked'].includes(status)) return { ok: false, reason: 'bad_status' }
  const all = listOutbox(db)
  const i = all.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  all[i] = { ...all[i], status, updatedAt: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString() }
  try { setMeta(db, KEY, JSON.stringify(all)); return { ok: true, item: all[i] } } catch (error) { return { ok: false, reason: error.message } }
}
