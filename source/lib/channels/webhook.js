/** v41 NapCat/OneBot webhook 鉴权：默认无 token 拒绝。 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { getChannelConfig } from './policy.js'

export function webhookTokenFor(db, channel = 'qq') {
  const env = channel === 'qq' ? process.env.DSH_MIND_NAPCAT_TOKEN : process.env.DSH_MIND_WEBHOOK_TOKEN
  if (env) return String(env)
  try { return String(getChannelConfig(db)?.channels?.[channel]?.webhookToken ?? '') } catch { return '' }
}

export function verifyWebhookToken({ db, channel = 'qq', headers = {} } = {}) {
  const expected = webhookTokenFor(db, channel)
  if (!expected) return { ok: false, reason: 'webhook_token_not_configured' }
  const h = headers ?? {}
  const raw = h['x-dsh-token'] ?? h['x-napcat-token'] ?? (h.authorization ?? '').replace(/^Bearer\s+/i, '')
  if (!raw) return { ok: false, reason: 'missing_token' }
  const a = createHash('sha256').update(String(raw)).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'bad_token' }
}
