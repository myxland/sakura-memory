/**
 * 加密覆盖审计：敏感记忆的正文/原话应外置，不应留明文。
 * 只报告，不自动改；给人看的清单。
 */
import { looksSensitive } from '../util/text.js'

export function auditEncryption(db) {
  let rows = []
  try {
    rows = db.prepare("SELECT id, sensitivity, detail, quote, value FROM memories WHERE lifecycle != 'deleted'").all()
  } catch {
    return { ok: true, total: 0, issues: [] }
  }
  const issues = []
  for (const r of rows) {
    const sensitive = r.sensitivity === 'sensitive' || r.sensitivity === 'restricted'
    if (sensitive && (r.detail || r.quote)) {
      issues.push({ id: r.id, kind: 'plaintext_field', sensitivity: r.sensitivity })
      continue
    }
    if (looksSensitive(r.value ?? '')) issues.push({ id: r.id, kind: 'sensitive_value', sensitivity: r.sensitivity })
  }
  return { ok: true, total: rows.length, sensitive: rows.filter((r) => r.sensitivity === 'sensitive' || r.sensitivity === 'restricted').length, issues }
}
