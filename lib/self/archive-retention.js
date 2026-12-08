/**
 * L0 归档保留/删除策略：只按天删，不碰事件真源与数据库记忆。
 * 删除是不可逆的，必须显式 confirm='DELETE'。
 */
import fs from 'node:fs'
import path from 'node:path'

function listDays(mind) {
  const dir = path.join(String(mind?.dataDir ?? ''), 'archive')
  try {
    return fs.readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(x)).map((x) => x.slice(0, 10)).sort()
  } catch { return [] }
}

export function archivePlan(mind, { keepDays = 30, nowMs = Date.now() } = {}) {
  const days = listDays(mind)
  const cutoff = new Date(Number(nowMs) - Math.max(1, Number(keepDays) || 30) * 86400000).toISOString().slice(0, 10)
  return days.map((day) => {
    const file = path.join(String(mind.dataDir), 'archive', day + '.jsonl')
    let bytes = 0
    try { bytes = fs.statSync(file).size } catch { /* ignore */ }
    return { day, bytes, old: day < cutoff }
  })
}

export function deleteArchiveDay(mind, day, { confirm = '', nowMs } = {}) {
  if (confirm !== 'DELETE') return { ok: false, reason: 'confirm_required' }
  const d = String(day ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: false, reason: 'bad_day' }
  const file = path.join(String(mind?.dataDir ?? ''), 'archive', d + '.jsonl')
  const view = path.join(String(mind?.dataDir ?? ''), 'archive', 'view', d + '.md')
  try {
    let removed = 0
    if (fs.existsSync(file)) { fs.unlinkSync(file); removed += 1 }
    if (fs.existsSync(view)) { fs.unlinkSync(view); removed += 1 }
    return { ok: true, day: d, removed, at: new Date(Number(nowMs) || Date.now()).toISOString() }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function trimArchive(mind, { keepDays = 30, confirm = '', nowMs } = {}) {
  if (confirm !== 'DELETE') return { ok: false, reason: 'confirm_required' }
  const plan = archivePlan(mind, { keepDays, nowMs })
  const removed = []
  for (const p of plan) if (p.old) { const r = deleteArchiveDay(mind, p.day, { confirm: 'DELETE', nowMs }); if (r.ok) removed.push(p.day) }
  return { ok: true, keepDays, removed, remaining: listDays(mind) }
}
