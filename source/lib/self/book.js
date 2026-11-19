/**
 * 记忆书：把卡里的事导成一份可保存的 HTML。
 * 不生成 PDF（避免额外依赖）；HTML 可打印成 PDF。
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export function buildMemoryBook(db, { name = '她', title = '', limit = 200, nowMs } = {}) {
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString().slice(0, 10)
  const rows = []
  try {
    const lim = Math.max(1, Math.min(1000, Number(limit) || 200))
    rows.push(...db.prepare("SELECT gist, COALESCE(occurred_at, created_at) AS at, memory_type FROM memories WHERE lifecycle != 'deleted' AND gist IS NOT NULL ORDER BY at DESC LIMIT ?").all(lim))
  } catch { /* ignore */ }
  const persons = []
  try { persons.push(...db.prepare('SELECT name FROM persons').all()) } catch { /* ignore */ }
  const body = rows.map((r) => `<li><span class="at">${esc(String(r.at).slice(0, 10))}</span> ${esc(r.gist)}</li>`).join('')
  const people = persons.map((p) => `<li>${esc(p.name)}</li>`).join('')
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title || (name + '的记忆书'))}</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 16px;line-height:1.7;color:#222}h1{font-size:22px}h2{font-size:16px;margin-top:28px}.at{color:#888;font-size:12px;margin-right:8px}li{margin:6px 0}</style></head>
<body><h1>${esc(title || (name + '的记忆书'))}</h1><p>生成于 ${at}</p>
<h2>记得的事（${rows.length}）</h2><ul>${body || '<li>还没有记忆。</li>'}</ul>
<h2>人物（${persons.length}）</h2><ul>${people || '<li>还没有人物。</li>'}</ul>
</body></html>`
  return { ok: true, html, count: rows.length, persons: persons.length }
}
