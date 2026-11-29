/** v38 评测导入：RoleEval CSV / 通用 JSONL。 */
export function parseCsvLine(line = '') {
  const out = []; let cur = ''; let q = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i += 1 } else q = !q }
    else if (ch === ',' && !q) { out.push(cur); cur = '' }
    else cur += ch
  }
  out.push(cur)
  return out
}

export function importRoleEvalCsv(text, { dimension = 'roleval' } = {}) {
  const lines = String(text ?? '').split(/\r?\n/).filter(Boolean)
  if (lines.length < 2) return { ok: false, reason: 'empty' }
  const head = parseCsvLine(lines[0]).map((x) => x.trim())
  const idx = (name) => head.indexOf(name)
  const iq = idx('question'); const ia = idx('answer')
  if (iq < 0) return { ok: false, reason: 'no_question_column' }
  const out = []
  for (const line of lines.slice(1)) {
    const cells = parseCsvLine(line)
    const options = head.map((h, i) => ['A', 'B', 'C', 'D'].includes(h) ? { key: h, text: cells[i] ?? '' } : null).filter(Boolean)
    const answer = ia >= 0 ? String(cells[ia] ?? '').trim().toUpperCase() : ''
    if (!options.length) continue
    out.push({ id: String(cells[idx('id')] ?? out.length), dimension, question: String(cells[iq] ?? ''), options, answer })
  }
  return { ok: true, questions: out, total: out.length }
}

export function importGenericJsonl(text, { dimension = 'default' } = {}) {
  const out = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const s = line.trim()
    if (!s) continue
    try {
      const q = JSON.parse(s)
      out.push({
        id: String(q.id ?? out.length),
        dimension: String(q.dimension ?? dimension),
        question: String(q.question ?? q.q ?? ''),
        options: Array.isArray(q.options) ? q.options.map((x, i) => ({ key: ['A', 'B', 'C', 'D'][i], text: String(x) })) : Object.entries(q.options ?? {}).map(([k, v]) => ({ key: k.toUpperCase(), text: String(v) })),
        answer: String(q.answer ?? q.gold ?? '').toUpperCase(),
      })
    } catch { /* skip bad line */ }
  }
  return { ok: true, questions: out, total: out.length }
}
