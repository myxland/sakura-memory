/** v41 NapCat/OneBot webhook 鉴权：默认无 token 拒绝；v42 接入 token 轮换存储。 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { getChannelConfig } from './policy.js'
import { hasChannelTokens, verifyChannelToken } from './token-rotation.js'

function safeEqual(raw, expected) {
  const a = createHash('sha256').update(String(raw)).digest()
  const b = createHash('sha256').update(String(expected)).digest()
  return timingSafeEqual(a, b)
}

function rawToken(headers) {
  const h = headers ?? {}
  const auth = String(h.authorization ?? '')
  return h['x-dsh-token'] ?? h['x-napcat-token'] ?? auth.replace(/^Bearer\s+/i, '')
}

/** 旧口径：环境变量优先，其次配置里的明文 token。保留给诊断/兼容。 */
export function webhookTokenFor(db, channel = 'qq') {
  const ch = String(channel ?? 'qq').trim().toLowerCase()
  const env = ch === 'qq' ? process.env.DSH_MIND_NAPCAT_TOKEN : process.env.DSH_MIND_WEBHOOK_TOKEN
  if (env) return String(env)
  try { return String(getChannelConfig(db)?.channels?.[ch]?.webhookToken ?? '') } catch { return '' }
}

/**
 * 校验顺序：
 * 1. 环境变量（外部部署覆盖，保持旧行为；轮换服务不碰环境变量）；
 * 2. 一旦该通道有轮换记录（任何状态），只认 hash 存储，不再回退到配置明文；
 *    - active 通过；
 *    - retired 且未过宽限期通过（`retired:true`）；
 *    - retired 过期 / revoked 拒绝；
 * 3. 没有轮换记录时，回退到 `channels.<id>.webhookToken` 明文比较（v41 兼容）。
 */
export function verifyWebhookToken({ db, channel = 'qq', headers = {}, nowMs } = {}) {
  const ch = String(channel ?? 'qq').trim().toLowerCase()
  const raw = rawToken(headers)
  const env = ch === 'qq' ? process.env.DSH_MIND_NAPCAT_TOKEN : process.env.DSH_MIND_WEBHOOK_TOKEN
  if (env) {
    if (!raw) return { ok: false, reason: 'missing_token' }
    return safeEqual(raw, env) ? { ok: true, source: 'env' } : { ok: false, reason: 'bad_token' }
  }

  if (hasChannelTokens(db, { channel: ch })) {
    if (!raw) return { ok: false, reason: 'missing_token' }
    const result = verifyChannelToken(db, { channel: ch, token: raw, nowMs })
    if (!result.ok) return result
    return { ...result, source: result.retired ? 'rotation_grace' : 'rotation' }
  }

  const expected = webhookTokenFor(db, ch)
  if (!expected) return { ok: false, reason: 'webhook_token_not_configured' }
  if (!raw) return { ok: false, reason: 'missing_token' }
  return safeEqual(raw, expected) ? { ok: true, source: 'config' } : { ok: false, reason: 'bad_token' }
}
