/** P2-08 未来语料：从 L0 导出 NDJSON，显式同意、脱敏、去重、train/eval 切分。 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { queryEvents } from '../archive/month.js'
import { looksSensitive } from '../util/text.js'

function h(text) { return createHash('sha256').update(String(text ?? '')).digest('hex') }

export function exportNdjson(mind, { from = '', to = '', sessionId = '', personId = '', consent = '', outFile = '', redact = true, dedupe = true, limit = 5000 } = {}) {
  if (consent !== 'explicit') return { ok: false, reason: 'consent_required' }
  const rows = queryEvents(mind, { from, to, sessionId, personId, limit })
  const seen = new Set()
  const lines = []
  let redacted = 0
  let dup = 0
  for (const r of rows) {
    const raw = String(r.text ?? '')
    if (redact && looksSensitive(raw)) { redacted += 1 }
    const text = redact && looksSensitive(raw) ? '[已脱敏]' : raw
    const key = h(text)
    if (dedupe && seen.has(key)) { dup += 1; continue }
    seen.add(key)
    lines.push({ id: r.ref, at: r.at, role: r.role, kind: r.kind, session_id: r.session_id, channel: r.channel, text, split: Number.parseInt(key.slice(0, 2), 16) % 10 === 0 ? 'eval' : 'train' })
  }
  const file = outFile
    ? path.resolve(outFile)
    : path.join(String(mind?.dataDir ?? ''), 'exports', 'corpus-' + new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '') + '.ndjson')
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  fs.writeFileSync(file, lines.map((x) => JSON.stringify(x)).join('\n') + (lines.length ? '\n' : ''), { mode: 0o600 })
  return { ok: true, file, count: lines.length, train: lines.filter((x) => x.split === 'train').length, eval: lines.filter((x) => x.split === 'eval').length, redacted, duplicate: dup, consent }
}
