/**
 * 主动消息草稿箱：她要说的话先存着，你点「发送」才排出。
 * 插件不直接发；approve 只标记可发，发送由宿主/适配层执行。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'proactive.drafts.v1'

export function listDrafts(db) {
  try { const v = JSON.parse(getMeta(db, KEY, '[]') ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}

export function addDraft(db, { text, reason = '', nowMs } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = { id: 'dr_' + at.toString(36), text: t.slice(0, 300), reason: String(reason).slice(0, 80), at: new Date(at).toISOString(), status: 'pending' }
  const all = listDrafts(db)
  all.unshift(item)
  try { setMeta(db, KEY, JSON.stringify(all.slice(0, 20))); return { ok: true, item } } catch (error) { return { ok: false, reason: error.message } }
}

export function decideDraft(db, { id, action, nowMs } = {}) {
  const all = listDrafts(db)
  const i = all.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  if (action === 'approve') all[i] = { ...all[i], status: 'approved', decidedAt: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString() }
  else if (action === 'discard') all[i] = { ...all[i], status: 'discarded', decidedAt: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString() }
  else return { ok: false, reason: 'bad_action' }
  try { setMeta(db, KEY, JSON.stringify(all)); return { ok: true, item: all[i] } } catch (error) { return { ok: false, reason: error.message } }
}
