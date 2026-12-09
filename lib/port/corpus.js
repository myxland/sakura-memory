export function qualityScore(text) {
  const s = String(text ?? '').trim()
  if (s.length < 4) return 0
  const uniq = new Set(s).size
  const repeat = 1 - Math.min(1, uniq / Math.max(1, s.length))
  const url = (s.match(/https?:\/\//g) ?? []).length
  const code = (s.match(/[{}<>]/g) ?? []).length
  const zh = (s.match(/[\u4e00-\u9fa5]/g) ?? []).length
  let score = Math.min(1, s.length / 40) * 0.35 + Math.min(1, zh / Math.max(1, s.length)) * 0.35 + (1 - repeat) * 0.2 + (1 - Math.min(1, (url + code) / 8)) * 0.1
  return Number(Math.max(0, Math.min(1, score)).toFixed(3))
}

/** P2-08 未来语料：从 L0 导出 NDJSON，显式同意、脱敏、去重、train/eval 切分。 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { queryEvents } from '../archive/month.js'
import { looksSensitive } from '../util/text.js'

function h(text) { return createHash('sha256').update(String(text ?? '')).digest('hex') }

export function exportNdjson(mind, { from = '', to = '', sessionId = '', personId = '', consent = '', outFile = '', redact = true, dedupe = true, minQuality = 0.15, limit = 5000 } = {}) {
  if (consent !== 'explicit') return { ok: false, reason: 'consent_required' }
  const rows = queryEvents(mind, { from, to, sessionId, personId, limit })
  const seen = new Set()
  const lines = []
  let redacted = 0
  let dup = 0
  let lowQuality = 0
  for (const r of rows) {
    const raw = String(r.text ?? '')
    if (redact && looksSensitive(raw)) { redacted += 1 }
    const text = redact && looksSensitive(raw) ? '[已脱敏]' : raw
    if (qualityScore(text) < Number(minQuality)) { lowQuality += 1; continue }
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
  return { ok: true, file, count: lines.length, train: lines.filter((x) => x.split === 'train').length, eval: lines.filter((x) => x.split === 'eval').length, redacted, duplicate: dup, lowQuality, consent }
}
