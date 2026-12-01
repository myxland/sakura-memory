/** T14 需求/动机：归属、自主、胜任、休息、被需要。 */
const NEEDS = Object.freeze(['belonging', 'autonomy', 'competence', 'rest', 'needed'])
const LABEL = { belonging: '归属', autonomy: '自主', competence: '胜任', rest: '休息', needed: '被需要' }
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS need_state (
    need TEXT PRIMARY KEY,
    value REAL NOT NULL DEFAULT 0.5,
    updated_at TEXT NOT NULL
  )`)
}

export function needsState(db, { nowMs } = {}) {
  ensure(db)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const out = {}
  for (const need of NEEDS) {
    let row = null
    try { row = db.prepare('SELECT value, updated_at FROM need_state WHERE need = ?').get(need) } catch { row = null }
    const base = row ? Number(row.value) : 0.5
    const last = row ? Date.parse(row.updated_at) : now
    const hours = Number.isFinite(last) ? Math.max(0, (now - last) / 3600000) : 0
    const value = Math.max(0, Math.min(1, base + (need === 'rest' ? hours * 0.03 : -hours * 0.01)))
    try { db.prepare('INSERT INTO need_state(need, value, updated_at) VALUES(?,?,?) ON CONFLICT(need) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(need, value, nowIso(now)) } catch { /* ignore */ }
    out[need] = { value: Number(value.toFixed(3)), label: LABEL[need] }
  }
  return { ok: true, at: nowIso(now), needs: out }
}

export function touchNeed(db, { need, delta = 0, nowMs } = {}) {
  if (!NEEDS.includes(String(need))) return { ok: false, reason: 'bad_need' }
  ensure(db)
  const st = needsState(db, { nowMs })
  const cur = Number(st.needs[need]?.value ?? 0.5)
  const next = Math.max(0, Math.min(1, cur + Number(delta || 0)))
  try { db.prepare('UPDATE need_state SET value = ?, updated_at = ? WHERE need = ?').run(next, nowIso(nowMs), need); return { ok: true, need, value: Number(next.toFixed(3)) } } catch (error) { return { ok: false, reason: error.message } }
}

export function needsBrief(db, { nowMs } = {}) {
  const st = needsState(db, { nowMs })
  const items = Object.entries(st.needs).map(([k, v]) => ({ ...v, key: k }))
  const low = items.filter((x) => x.value < 0.3).sort((a, b) => a.value - b.value).slice(0, 2)
  const high = items.filter((x) => x.value > 0.75).sort((a, b) => b.value - a.value).slice(0, 1)
  const parts = []
  if (low.length) parts.push('缺：' + low.map((x) => x.label).join('、'))
  if (high.length) parts.push('足：' + high.map((x) => x.label).join('、'))
  return parts.length ? '【她现在的需要】' + parts.join('；') : ''
}
