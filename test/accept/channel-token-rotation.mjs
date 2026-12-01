#!/usr/bin/env node
/** v42 D30 通道 token 轮换：生成 / 宽限 / 失效 / 撤销 / 脱敏 / 持久化 / webhook 接入；无网络。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { getChannelConfig, setChannelConfig, redactChannelConfig } from '../../lib/channels/policy.js'
import {
  createChannelTokenRotator,
  expireRetiredTokens,
  generateChannelToken,
  getChannelTokenStatus,
  hasChannelTokens,
  hashChannelToken,
  listChannelTokenEvents,
  listChannelTokens,
  revokeChannelToken,
  rotateChannelToken,
  tokenPrefix,
  verifyChannelToken,
} from '../../lib/channels/token-rotation.js'
import { verifyWebhookToken } from '../../lib/channels/webhook.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const NOW = Date.parse('2026-11-30T12:00:00+08:00')
const GRACE = 60 * 1000

function mkMind() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'token-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { db: mind.db, mind, root, close() { mind.close?.(); fs.rmSync(root, { recursive: true, force: true }) } }
}

await check('TR-1 生成 token：只落 hash，明文只返回一次', () => {
  const h = mkMind()
  try {
    const plaintext = 'A'.repeat(32)
    const r = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: plaintext })
    assert(r.ok && r.version === 1, JSON.stringify(r))
    assert(r.token === plaintext, 'plaintext returned once')
    assert(r.tokenPrefix !== plaintext && plaintext.startsWith(r.tokenPrefix.slice(0, 8)), JSON.stringify(r.tokenPrefix))
    assert(r.hashAlgorithm === 'sha256', JSON.stringify(r))
    const v = verifyChannelToken(h.db, { channel: 'qq', token: plaintext, nowMs: NOW })
    assert(v.ok && v.status === 'active' && v.retired === false, JSON.stringify(v))
    const rows = h.db.prepare('SELECT token_hash, token_prefix FROM channel_tokens').all()
    assert(rows.length === 1, JSON.stringify(rows))
    assert(rows[0].token_hash === hashChannelToken(plaintext), 'hash stored')
    assert(!JSON.stringify(rows).includes(plaintext), 'plaintext not in table')
    const cfg = getChannelConfig(h.db)
    assert(cfg.channels.qq.webhookToken === '', 'config plaintext cleared')
    assert(cfg.channels.qq.webhookTokenRotated === true && cfg.channels.qq.webhookTokenVersion === 1, JSON.stringify(cfg.channels.qq))
    const red = redactChannelConfig(cfg).channels.qq
    assert(red.webhookTokenSet === true && !('webhookToken' in red), JSON.stringify(red))
    const generated = generateChannelToken()
    assert(generated.length >= 32 && generated !== generateChannelToken(), 'generated high entropy')
    assert(tokenPrefix('short').length < 8, tokenPrefix('short'))
  } finally { h.close() }
})

await check('TR-2 轮换：旧 token 宽限期内仍可用，新 token 立即生效', () => {
  const h = mkMind()
  try {
    const first = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: 'old-token-rotation-01' })
    assert(first.ok, JSON.stringify(first))
    const second = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, graceMs: GRACE, token: 'new-token-rotation-02' })
    assert(second.ok && second.version === 2, JSON.stringify(second))
    assert(second.retired.length === 1 && second.retired[0].version === 1 && second.retired[0].status === 'retired', JSON.stringify(second.retired))
    const newest = verifyChannelToken(h.db, { channel: 'qq', token: second.token, nowMs: NOW + 1 })
    assert(newest.ok && newest.status === 'active' && newest.version === 2, JSON.stringify(newest))
    const old = verifyChannelToken(h.db, { channel: 'qq', token: first.token, nowMs: NOW + 1 })
    assert(old.ok && old.retired === true && old.version === 1, JSON.stringify(old))
    assert(old.expiresInMs > 0 && old.graceUntil === second.graceUntil, JSON.stringify(old))
    const status = getChannelTokenStatus(h.db, { channel: 'qq', nowMs: NOW + 1 })
    assert(status.activeVersion === 2 && status.retiredVersions.includes(1), JSON.stringify(status))
  } finally { h.close() }
})

await check('TR-3 宽限期到点：旧 token 失效并标 expired', () => {
  const h = mkMind()
  try {
    const first = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: 'old-token-rotation-03' })
    const second = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, graceMs: GRACE, token: 'new-token-rotation-04' })
    const expired = verifyChannelToken(h.db, { channel: 'qq', token: first.token, nowMs: NOW + GRACE + 1 })
    assert(!expired.ok && expired.reason === 'token_expired', JSON.stringify(expired))
    const still = verifyChannelToken(h.db, { channel: 'qq', token: second.token, nowMs: NOW + GRACE + 1 })
    assert(still.ok && still.status === 'active', JSON.stringify(still))
    const rows = listChannelTokens(h.db, { channel: 'qq', nowMs: NOW + GRACE + 1 })
    assert(rows.some((x) => x.version === 1 && x.status === 'expired'), JSON.stringify(rows))
    const status = getChannelTokenStatus(h.db, { channel: 'qq', nowMs: NOW + GRACE + 1 })
    assert(status.counts.expired >= 1 && status.activeVersion === 2, JSON.stringify(status))
    const again = expireRetiredTokens(h.db, { channel: 'qq', nowMs: NOW + GRACE + 2 })
    assert(again.ok && again.expired === 0, JSON.stringify(again))
  } finally { h.close() }
})

await check('TR-4 手动撤销：立即失效，重复撤销幂等', () => {
  const h = mkMind()
  try {
    const r = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: 'revoke-token-rotation-05' })
    assert(r.ok, JSON.stringify(r))
    const revoked = revokeChannelToken(h.db, { channel: 'qq', version: r.version, nowMs: NOW + 1 })
    assert(revoked.ok && revoked.revoked === 1 && revoked.versions.includes(r.version), JSON.stringify(revoked))
    const v = verifyChannelToken(h.db, { channel: 'qq', token: r.token, nowMs: NOW + 2 })
    assert(!v.ok && v.reason === 'token_revoked', JSON.stringify(v))
    assert(revokeChannelToken(h.db, { channel: 'qq', version: r.version, nowMs: NOW + 3 }).reason === 'token_not_found', 'second revoke')
    const all = revokeChannelToken(h.db, { channel: 'qq', nowMs: NOW + 4 })
    assert(all.ok && all.revoked === 0, JSON.stringify(all))
    const status = getChannelTokenStatus(h.db, { channel: 'qq', nowMs: NOW + 4 })
    assert(status.activeVersion === null && status.counts.revoked === 1, JSON.stringify(status))
  } finally { h.close() }
})

await check('TR-5 旧明文配置收编：宽限兼容后失效，配置不留明文', () => {
  const h = mkMind()
  try {
    const legacy = 'legacy-plain-token-06'
    setChannelConfig(h.db, { channels: { qq: { enabled: true, webhookToken: legacy } } })
    const r = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, graceMs: GRACE, token: 'new-token-rotation-07' })
    assert(r.ok && r.legacyImported && r.legacyImported.version === 1, JSON.stringify(r))
    assert(r.version === 2, JSON.stringify(r))
    const during = verifyChannelToken(h.db, { channel: 'qq', token: legacy, nowMs: NOW + 1 })
    assert(during.ok && during.retired === true && during.source === 'legacy', JSON.stringify(during))
    const after = verifyChannelToken(h.db, { channel: 'qq', token: legacy, nowMs: NOW + GRACE + 1 })
    assert(!after.ok && after.reason === 'token_expired', JSON.stringify(after))
    const cfg = getChannelConfig(h.db)
    assert(cfg.channels.qq.webhookToken === '', 'cleared')
    assert(cfg.channels.qq.enabled === true, 'other fields kept')
    const cfgText = JSON.stringify(cfg)
    assert(!cfgText.includes(legacy), 'config has no plaintext')
    const allTokens = JSON.stringify(listChannelTokens(h.db, { channel: 'qq', includeHashes: true, nowMs: NOW + GRACE + 2 }))
    assert(!allTokens.includes(legacy), 'token table has no plaintext')
    const events = JSON.stringify(listChannelTokenEvents(h.db, { channel: 'qq' }))
    assert(!events.includes(legacy), 'events have no plaintext')
    assert(events.includes('import_legacy') && events.includes('rotate') && events.includes('expire'), events)
  } finally { h.close() }
})

await check('TR-6 轮换/校验/撤销全过程不向控制台输出明文', () => {
  const h = mkMind()
  const captured = []
  const methods = ['log', 'error', 'warn', 'info', 'debug']
  const originals = Object.fromEntries(methods.map((m) => [m, console[m]]))
  const token = 'console-secret-token-08'
  try {
    for (const m of methods) console[m] = (...args) => captured.push(args.map(String).join(' '))
    const r = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token })
    verifyChannelToken(h.db, { channel: 'qq', token, nowMs: NOW })
    verifyChannelToken(h.db, { channel: 'qq', token: 'wrong-token-rotation-08', nowMs: NOW })
    revokeChannelToken(h.db, { channel: 'qq', version: r.version, nowMs: NOW })
  } finally {
    for (const m of methods) console[m] = originals[m]
  }
  const text = captured.join('\n')
  assert(text === '', 'unexpected console output: ' + text)
  assert(!JSON.stringify(listChannelTokenEvents(h.db, { channel: 'qq' })).includes(token), 'event leak')
})

await check('TR-7 连续轮换：版本单调、只有一个 active、旧版本全部失效', () => {
  const h = mkMind()
  try {
    const t1 = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: 'sequence-token-rotation-09' })
    const t2 = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW + 1, graceMs: 0, token: 'sequence-token-rotation-10' })
    const t3 = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW + 2, graceMs: 0, token: 'sequence-token-rotation-11' })
    assert(t1.version === 1 && t2.version === 2 && t3.version === 3, JSON.stringify([t1.version, t2.version, t3.version]))
    assert(!verifyChannelToken(h.db, { channel: 'qq', token: t1.token, nowMs: NOW + 3 }).ok, 'v1 revoked')
    assert(!verifyChannelToken(h.db, { channel: 'qq', token: t2.token, nowMs: NOW + 3 }).ok, 'v2 revoked')
    assert(verifyChannelToken(h.db, { channel: 'qq', token: t3.token, nowMs: NOW + 3 }).ok, 'v3 active')
    const rows = listChannelTokens(h.db, { channel: 'qq', nowMs: NOW + 3 })
    assert(rows.filter((x) => x.status === 'active').length === 1, JSON.stringify(rows))
    assert(rows.filter((x) => x.status === 'revoked').length === 2, JSON.stringify(rows))
  } finally { h.close() }
})

await check('TR-8 跨重启：hash 与配置元数据持久化，token 仍可用', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'token-reopen-'))
  const dir = path.join(root, 'd'); const ks = path.join(root, 'k')
  let token = ''
  try {
    const m1 = createMind({ dataDir: dir, keystore: ks, tz: 'Asia/Hong_Kong' })
    try {
      const r = rotateChannelToken(m1.db, { channel: 'qq', nowMs: NOW, token: 'reopen-token-rotation-12' })
      assert(r.ok, JSON.stringify(r))
      token = r.token
    } finally { m1.close?.() }
    const m2 = createMind({ dataDir: dir, keystore: ks, tz: 'Asia/Hong_Kong' })
    try {
      assert(hasChannelTokens(m2.db, { channel: 'qq' }), 'tokens persisted')
      const v = verifyChannelToken(m2.db, { channel: 'qq', token, nowMs: NOW + 10 })
      assert(v.ok && v.status === 'active', JSON.stringify(v))
      const cfg = getChannelConfig(m2.db)
      assert(cfg.channels.qq.webhookTokenRotated === true, JSON.stringify(cfg.channels.qq))
    } finally { m2.close?.() }
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

await check('TR-9 webhook 鉴权接入：新 token / 宽限旧 token / 过期 / Bearer / 缺省', () => {
  const h = mkMind()
  try {
    setChannelConfig(h.db, { channels: { qq: { enabled: true, dryRun: true, webhookToken: 'legacy-webhook-token-13' } } })
    const r = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, graceMs: GRACE, token: 'webhook-token-rotation-14' })
    assert(r.ok, JSON.stringify(r))
    const fresh = verifyWebhookToken({ db: h.db, channel: 'qq', headers: { 'x-dsh-token': r.token }, nowMs: NOW + 1 })
    assert(fresh.ok && fresh.source === 'rotation' && fresh.version === r.version, JSON.stringify(fresh))
    const bearer = verifyWebhookToken({ db: h.db, channel: 'qq', headers: { authorization: `Bearer ${r.token}` }, nowMs: NOW + 1 })
    assert(bearer.ok && bearer.source === 'rotation', JSON.stringify(bearer))
    const old = verifyWebhookToken({ db: h.db, channel: 'qq', headers: { 'x-dsh-token': 'legacy-webhook-token-13' }, nowMs: NOW + 1 })
    assert(old.ok && old.source === 'rotation_grace' && old.retired === true, JSON.stringify(old))
    const expired = verifyWebhookToken({ db: h.db, channel: 'qq', headers: { 'x-dsh-token': 'legacy-webhook-token-13' }, nowMs: NOW + GRACE + 1 })
    assert(!expired.ok && expired.reason === 'token_expired', JSON.stringify(expired))
    const wrong = verifyWebhookToken({ db: h.db, channel: 'qq', headers: { 'x-dsh-token': 'nope' }, nowMs: NOW + 1 })
    assert(!wrong.ok && wrong.reason === 'bad_token', JSON.stringify(wrong))
    const missing = verifyWebhookToken({ db: h.db, channel: 'qq', headers: {}, nowMs: NOW + 1 })
    assert(!missing.ok && missing.reason === 'missing_token', JSON.stringify(missing))
    const nf = verifyWebhookToken({ db: h.db, channel: 'wechat', headers: { 'x-dsh-token': 'anything' }, nowMs: NOW + 1 })
    assert(!nf.ok && nf.reason === 'webhook_token_not_configured', JSON.stringify(nf))
  } finally { h.close() }
})

await check('TR-10 明文配置回退仍在（未轮换通道）', () => {
  const h = mkMind()
  try {
    setChannelConfig(h.db, { channels: { qq: { webhookToken: 'config-only-token-15' } } })
    assert(!hasChannelTokens(h.db, { channel: 'qq' }), 'no rotation yet')
    const ok = verifyWebhookToken({ db: h.db, channel: 'qq', headers: { 'x-dsh-token': 'config-only-token-15' }, nowMs: NOW })
    assert(ok.ok && ok.source === 'config', JSON.stringify(ok))
    const bad = verifyWebhookToken({ db: h.db, channel: 'qq', headers: { 'x-dsh-token': 'bad' }, nowMs: NOW })
    assert(!bad.ok && bad.reason === 'bad_token', JSON.stringify(bad))
    const none = verifyWebhookToken({ db: h.db, channel: 'wechat', headers: {}, nowMs: NOW })
    assert(!none.ok && none.reason === 'webhook_token_not_configured', JSON.stringify(none))
  } finally { h.close() }
})

await check('TR-11 参数与错误语义稳定', () => {
  const h = mkMind()
  try {
    assert(rotateChannelToken(null, {}).reason === 'missing_db', 'missing db')
    assert(rotateChannelToken(h.db, { channel: '' }).reason === 'missing_channel', 'missing channel')
    assert(rotateChannelToken(h.db, { channel: 'bad channel' }).reason === 'bad_channel', 'bad channel')
    assert(rotateChannelToken(h.db, { channel: 'qq', token: 'short' }).reason === 'token_too_short', 'short token')
    assert(rotateChannelToken(h.db, { channel: 'qq', token: 'x'.repeat(600) }).reason === 'token_too_long', 'long token')
    assert(rotateChannelToken(h.db, { channel: 'qq', token: 'space token rotation 16' }).reason === 'bad_token', 'whitespace token')
    const first = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: 'reuse-token-rotation-16' })
    assert(first.ok, JSON.stringify(first))
    assert(rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: 'reuse-token-rotation-16' }).reason === 'token_reused', 'reuse')
    assert(verifyChannelToken(h.db, { channel: 'wechat', token: 'whatever-token-rotation-16' }).reason === 'no_tokens', 'no tokens')
    assert(verifyChannelToken(h.db, { channel: 'qq', token: '' }).reason === 'missing_token', 'missing token')
    assert(revokeChannelToken(h.db, { channel: 'qq', version: 'x' }).reason === 'bad_version', 'bad version')
    assert(revokeChannelToken(h.db, { channel: 'qq', version: 99 }).reason === 'token_not_found', 'not found')
    const upper = rotateChannelToken(h.db, { channel: ' QQ ', nowMs: NOW, token: 'case-token-rotation-17' })
    assert(upper.ok && upper.channel === 'qq', JSON.stringify(upper))
  } finally { h.close() }
})

await check('TR-12 工厂 + 审计事件（只含前缀，不含 hash/明文）', () => {
  const h = mkMind()
  try {
    const rotator = createChannelTokenRotator({ db: h.db, now: () => NOW })
    const r = rotator.rotate({ channel: 'qq', graceMs: GRACE, token: 'factory-token-rotation-18' })
    assert(r.ok, JSON.stringify(r))
    assert(rotator.verify({ channel: 'qq', token: r.token }).ok, 'verify')
    assert(rotator.status({ channel: 'qq' }).activeVersion === 1, 'status')
    const events = rotator.events({ channel: 'qq' })
    assert(events.length === 1 && events[0].action === 'rotate' && events[0].version === 1, JSON.stringify(events))
    const eventText = JSON.stringify(events)
    assert(!eventText.includes(r.token) && !eventText.includes('sha256:'), 'event leak')
    const listed = rotator.list({ channel: 'qq' })
    assert(listed.length === 1 && !('tokenHash' in listed[0]), JSON.stringify(listed))
    const withHashes = rotator.list({ channel: 'qq', includeHashes: true })
    assert(withHashes[0].tokenHash.startsWith('sha256:') && withHashes[0].tokenHash === hashChannelToken(r.token), JSON.stringify(withHashes[0]))
  } finally { h.close() }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
