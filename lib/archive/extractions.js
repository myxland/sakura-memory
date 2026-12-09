/** P2-03：两次提取只追加，可对比；不覆盖旧记录。 */
import { getExtraction } from './catalog.js'

export function compareExtractions(mind, aId, bId) {
  const a = getExtraction(mind, aId)
  const b = getExtraction(mind, bId)
  if (!a || !b) return { ok: false, reason: 'extraction_not_found' }
  const meta = (x) => { try { return JSON.parse(x.meta_json ?? 'null') } catch { return null } }
  const fields = {}
  for (const k of ['stage', 'model', 'prompt_version', 'status', 'from_ref', 'to_ref', 'at']) {
    if (String(a[k] ?? '') !== String(b[k] ?? '')) fields[k] = { from: a[k] ?? null, to: b[k] ?? null }
  }
  const ca = Number(meta(a)?.count ?? 0)
  const cb = Number(meta(b)?.count ?? 0)
  if (ca !== cb) fields.count = { from: ca, to: cb }
  return { ok: true, same: Object.keys(fields).length === 0, a: { id: a.id, ...JSON.parse(a.meta_json ?? '{}') }, b: { id: b.id, ...JSON.parse(b.meta_json ?? '{}') }, diff: fields }
}
