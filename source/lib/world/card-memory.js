/**
 * 卡-卡记忆：她记得另一张卡在房间里说过什么。
 * 只记听到的，不当事实；来源 heard，置信中等。
 */
export function recordCardSaid(db, { from = '', text = '', room = '', nowMs } = {}) {
  const f = String(from ?? '').trim()
  const t = String(text ?? '').trim()
  if (!f || !t) return { ok: false, reason: 'missing_from_or_text' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const id = 'cm_' + at.toString(36)
  try {
    db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
      id, 'owner', 'user', 'episodic', (f + '说：' + t).slice(0, 200), 'heard', 'observed', 0.6, 0.35, 'active', 'none', new Date(at).toISOString(),
    )
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 注入用：最近听到另一张卡说的一句。 */
export function cardSaidBrief(db) {
  try {
    const row = db.prepare("SELECT gist FROM memories WHERE origin = 'heard' AND gist LIKE '%说：%' AND lifecycle = 'active' ORDER BY created_at DESC LIMIT 1").get()
    return row ? '【她听到】' + String(row.gist).slice(0, 100) : ''
  } catch {
    return ''
  }
}
