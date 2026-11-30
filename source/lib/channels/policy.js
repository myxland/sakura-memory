/** v37 外发闸门：默认关闭，默认干跑；白名单/静默/日额/去重/长度。 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'channels.config.v1'
export const CHANNEL_IDS = Object.freeze(['bili', 'qq', 'wechat', 'tieba', 'nga', 'douyin'])

const base = () => ({
  enabled: false,
  channels: Object.fromEntries(CHANNEL_IDS.map((id) => [id, { enabled: false, dryRun: true, autoReply: false, maxReplyChars: 500, contextChars: 1200, autoDrain: false, blockFabrication: false, qualityGate: false, allowlist: [], dailyCap: 20, quiet: { start: '23:30', end: '08:00' } }])),
})

export function getChannelConfig(db) {
  let raw = null
  try { raw = JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { raw = null }
  const def = base()
  if (!raw || typeof raw !== 'object') return def
  return { ...def, ...raw, channels: { ...def.channels, ...(raw.channels ?? {}) } }
}

export function setChannelConfig(db, patch = {}) {
  const cur = getChannelConfig(db)
  const channels = { ...cur.channels }
  for (const [id, value] of Object.entries(patch.channels ?? {})) {
    if (value && typeof value === 'object') channels[id] = { ...(channels[id] ?? {}), ...value }
  }
  const next = { ...cur, ...patch, channels }
  try { setMeta(db, KEY, JSON.stringify(next)); return { ok: true, config: next } } catch (error) { return { ok: false, reason: error.message } }
}

/** 返回给前端/HTTP 的脱敏配置：不暴露 token 明文，只告诉是否已设置。 */
export function redactChannelConfig(config) {
  const channels = {}
  for (const [id, c] of Object.entries(config?.channels ?? {})) {
    const { webhookToken, ...rest } = c ?? {}
    channels[id] = { ...rest, webhookTokenSet: Boolean(webhookToken) }
  }
  return { ...config, channels }
}

function minutes(hhmm) { const [h, m] = String(hhmm ?? '').split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null }
function inQuiet(now, quiet) {
  const s = minutes(quiet?.start); const e = minutes(quiet?.end)
  if (s === null || e === null) return false
  const d = new Date(now); const cur = d.getHours() * 60 + d.getMinutes()
  return s <= e ? (cur >= s && cur < e) : (cur >= s || cur < e)
}
function bigrams(s) { const t = String(s ?? ''); const out = new Set(); for (let i = 0; i < t.length - 1; i += 1) out.add(t.slice(i, i + 2)); return out }
export function similarity(a, b) {
  if (String(a) === String(b)) return 1
  const A = bigrams(a); const B = bigrams(b)
  if (!A.size || !B.size) return 0
  let hit = 0
  for (const x of A) if (B.has(x)) hit += 1
  return hit / Math.max(A.size, B.size)
}

export function checkOutbound({ db, channel, conversationId = '', text = '', nowMs, sentToday = 0, recentTexts = [] } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const cfg = getChannelConfig(db)
  const c = cfg.channels?.[channel]
  if (!cfg.enabled) return { ok: false, reason: 'global_disabled' }
  if (!c || !c.enabled) return { ok: false, reason: 'channel_disabled' }
  if (inQuiet(now, c.quiet)) return { ok: false, reason: 'quiet_hours' }
  if (Array.isArray(c.allowlist) && c.allowlist.length && !c.allowlist.includes(String(conversationId))) return { ok: false, reason: 'not_allowlisted' }
  if (Number(sentToday) >= Number(c.dailyCap ?? 20)) return { ok: false, reason: 'daily_cap' }
  const maxChars = Math.max(20, Math.min(2000, Number(c.maxReplyChars ?? 500) || 500))
  if (String(text).length > maxChars) return { ok: false, reason: 'text_too_long', maxChars }
  if ((recentTexts ?? []).some((x) => similarity(x, text) > 0.85)) return { ok: false, reason: 'duplicate' }
  return { ok: true, dryRun: c.dryRun !== false, channel, conversationId }
}
