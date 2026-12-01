/** v42 记忆审计快照：人可读 markdown，不替代 SQLite 真源。 */
import { decryptField } from '../sem/store.js'
const cell = (x) => String(x ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()

export function exportMemoryMarkdown(db, { title = '记忆审计快照', limit = 200, nowMs, kek = null } = {}) {
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  let rows = []
  try {
    rows = db.prepare("SELECT id, gist, quote, importance, lifecycle, protected, created_at, valid_from, valid_until FROM memories WHERE lifecycle != 'deleted' ORDER BY created_at DESC LIMIT ?").all(Math.max(1, Math.min(1000, Number(limit) || 200)))
  } catch { rows = [] }
  const lines = [`# ${title}`, '', `导出时间：${at}`, `条数：${rows.length}`, '', '| 时间 | 摘要 | 重要性 | 保护 | 生命周期 | 有效期 |', '|---|---|---:|---|---|---|']
  try {
  for (const r of rows) {
    const validity = r.valid_from || r.valid_until ? `${cell(r.valid_from) || '?'} → ${cell(r.valid_until) || '?'}` : ''
    const gist = kek ? decryptField(r.gist, kek) : r.gist
    const quote = kek ? decryptField(r.quote, kek) : r.quote
    lines.push(`| ${cell(r.created_at)} | ${cell(gist || quote || r.id)} | ${Number(r.importance ?? 0).toFixed(2)} | ${Number(r.protected) === 1 ? '是' : ''} | ${cell(r.lifecycle)} | ${validity} |`)
  }
  } catch (error) { return { ok: false, error: String(error.message ?? error) } }
  if (!rows.length) lines.push('| - | （空） | 0 |  |  |  |')
  return { ok: true, at, total: rows.length, markdown: lines.join('\n') + '\n' }
}
