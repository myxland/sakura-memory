/** P-07 记忆回扣：未完成话题/到期承诺/偏好/共同经历，一次只选一条。 */
import { listOpenLoops } from '../self/openloops.js'
import { openPromises } from '../self/promises.js'

export function selectCallback(db, { nowMs, personId = '' } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const candidates = []
  for (const x of listOpenLoops(db)) {
    if (x.status !== 'open') continue
    const age = now - Number(x.createdAt ?? 0)
    if (age < 12 * 3600 * 1000) continue
    candidates.push({ kind: 'open_loop', ref: 'ol:' + x.id, text: String(x.topic ?? '').slice(0, 80), at: x.createdAt, priority: 60 })
  }
  try {
    for (const p of openPromises(db, { limit: 20 })) {
      if (!p.due_at) continue
      const due = Date.parse(p.due_at)
      if (!Number.isFinite(due) || due > now) continue
      candidates.push({ kind: 'promise_due', ref: 'pr:' + p.id, text: String(p.text ?? '').slice(0, 80), at: p.due_at, priority: 90 })
    }
  } catch { /* ignore */ }
  candidates.sort((a, b) => b.priority - a.priority || String(a.at).localeCompare(String(b.at)))
  const one = candidates[0] ?? null
  return { ok: true, item: one, alternatives: candidates.length }
}

export function callbackBrief(db, opts = {}) {
  const r = selectCallback(db, opts)
  if (!r.item) return ''
  const label = r.item.kind === 'promise_due' ? '答应过、到期了' : '之前没聊完'
  return '【回扣】' + label + '：' + r.item.text + '（可以问一句，别下结论）'
}