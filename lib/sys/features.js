/**
 * 功能开关（Q10）：新功能可关、可回滚。
 * 默认全开；关闭后调用方应显式降级。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'features.v1'
const DEFAULTS = Object.freeze({ notices: true, drafts: true, outbox: true, relationGraph: true, conflicts: true, learn: true })

export function getFeatures(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '{}') ?? '{}')
    return { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) }
  } catch { return { ...DEFAULTS } }
}

export function setFeature(db, { key, enabled } = {}) {
  if (!(key in DEFAULTS)) return { ok: false, reason: 'unknown_feature' }
  const cur = getFeatures(db)
  cur[key] = Boolean(enabled)
  try { setMeta(db, KEY, JSON.stringify(cur)); return { ok: true, features: cur } } catch (error) { return { ok: false, reason: error.message } }
}
