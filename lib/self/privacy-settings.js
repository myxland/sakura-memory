/** v35 隐私设置：秘密访问级别 / 敏感脱敏 / 边界提示。只影响展示与注入策略。 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'privacy.settings.v1'
export const SECRET_ACCESS = Object.freeze(['owner', 'ask', 'all'])

export function getPrivacySettings(db) {
  let raw = null
  try { raw = JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { raw = null }
  const s = raw && typeof raw === 'object' ? raw : {}
  return {
    secretAccess: SECRET_ACCESS.includes(s.secretAccess) ? s.secretAccess : 'owner',
    redactSensitive: s.redactSensitive !== false,
    showBoundaries: s.showBoundaries !== false,
    updatedAt: s.updatedAt ?? null,
  }
}

export function setPrivacySettings(db, patch = {}) {
  const cur = getPrivacySettings(db)
  const next = {
    secretAccess: SECRET_ACCESS.includes(patch.secretAccess) ? patch.secretAccess : cur.secretAccess,
    redactSensitive: patch.redactSensitive === undefined ? cur.redactSensitive : patch.redactSensitive === true,
    showBoundaries: patch.showBoundaries === undefined ? cur.showBoundaries : patch.showBoundaries === true,
    updatedAt: new Date().toISOString(),
  }
  try { setMeta(db, KEY, JSON.stringify(next)); return { ok: true, settings: next } } catch (error) { return { ok: false, reason: error.message } }
}

export function privacyAllowsSecrets(settings = {}) { const s = settings && typeof settings === 'object' ? settings : {}; return s.secretAccess === 'owner' || s.secretAccess === 'all' }
export function privacyAllowsBoundaries(settings = {}) { return (settings && typeof settings === 'object' ? settings : {}).showBoundaries !== false }

export function redactMemoryItem(m, settings = {}) {
  const s = settings && typeof settings === 'object' ? settings : {}
  if (s.redactSensitive === false) return m
  if (!['sensitive', 'restricted'].includes(String(m?.sensitivity))) return m
  return { ...m, gist: '[已脱敏]', quote: null, title: m?.title ? '[已脱敏]' : null }
}
