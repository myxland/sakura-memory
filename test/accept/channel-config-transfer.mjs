#!/usr/bin/env node
/** v42 D31 通道配置导入/导出：版本化 JSON / 脱敏 / 校验 / 未知通道 / 冲突策略；无网络。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { CHANNEL_IDS, getChannelConfig, setChannelConfig } from '../../lib/channels/policy.js'
import {
  CONFIG_TRANSFER_KIND,
  CONFIG_TRANSFER_VERSION,
  exportChannelConfig,
  importChannelConfig,
  validateChannelConfigDocument,
} from '../../lib/channels/config-transfer.js'
import { rotateChannelToken, verifyChannelToken } from '../../lib/channels/token-rotation.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const NOW = Date.parse('2026-11-30T12:00:00+08:00')

function mkMind() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { db: mind.db, mind, root, close() { mind.close?.(); fs.rmSync(root, { recursive: true, force: true }) } }
}

const doc = (channels = {}, extra = {}) => ({ kind: CONFIG_TRANSFER_KIND, version: CONFIG_TRANSFER_VERSION, config: { ...extra, channels } })
const codes = (result) => (result.errors ?? []).map((item) => item.code)
const redactedQq = (result) => result.config?.channels?.qq

await check('CT-1 导出：版本化 + 默认脱敏，明文导出被拒绝', () => {
  const h = mkMind()
  try {
    setChannelConfig(h.db, {
      enabled: true,
      channels: {
        qq: {
          enabled: true,
          dryRun: false,
          webhookToken: 'export-secret-01',
          token: 'generic-token-01',
          secret: 'generic-secret-01',
          password: 'generic-password-01',
          apiKey: 'generic-api-01',
          allowlist: ['u1'],
          dailyCap: 33,
        },
      },
    })
    const ex = exportChannelConfig({ db: h.db, nowMs: NOW })
    assert(ex.ok && ex.document && typeof ex.json === 'string', JSON.stringify(ex.ok))
    assert(ex.document.kind === CONFIG_TRANSFER_KIND && ex.document.version === 1, JSON.stringify(ex.document))
    assert(ex.document.exportedAt === '2026-11-30T04:00:00.000Z' && ex.document.redacted === true, JSON.stringify(ex.document))
    for (const secret of ['export-secret-01', 'generic-token-01', 'generic-secret-01', 'generic-password-01', 'generic-api-01']) {
      assert(!ex.json.includes(secret), 'plaintext leaked: ' + secret)
    }
    assert(!('webhookToken' in ex.document.config.channels.qq), JSON.stringify(ex.document.config.channels.qq))
    assert(ex.document.config.channels.qq.webhookTokenSet === true, JSON.stringify(ex.document.config.channels.qq))
    const refused = exportChannelConfig({ db: h.db, redact: false, nowMs: NOW })
    assert(!refused.ok && refused.reason === 'plaintext_export_disabled', JSON.stringify(refused))
  } finally { h.close() }
})

await check('CT-2 校验：kind/version/config/类型/范围/quiet/allowlist', () => {
  const missingKind = validateChannelConfigDocument({ version: 1, config: { channels: {} } })
  assert(codes(missingKind).includes('missing_kind'), JSON.stringify(missingKind))
  const badKind = validateChannelConfigDocument({ kind: 'x', version: 1, config: { channels: {} } })
  assert(codes(badKind).includes('bad_kind'), JSON.stringify(badKind))
  const missingVersion = validateChannelConfigDocument({ kind: CONFIG_TRANSFER_KIND, config: { channels: {} } })
  assert(codes(missingVersion).includes('missing_version'), JSON.stringify(missingVersion))
  const badVersion = validateChannelConfigDocument({ kind: CONFIG_TRANSFER_KIND, version: '1', config: { channels: {} } })
  assert(codes(badVersion).includes('bad_version'), JSON.stringify(badVersion))
  const newer = validateChannelConfigDocument({ kind: CONFIG_TRANSFER_KIND, version: 2, config: { channels: {} } })
  assert(codes(newer).includes('unsupported_version'), JSON.stringify(newer))
  const missingConfig = validateChannelConfigDocument({ kind: CONFIG_TRANSFER_KIND, version: 1 })
  assert(codes(missingConfig).includes('missing_config'), JSON.stringify(missingConfig))
  const badChannels = validateChannelConfigDocument({ kind: CONFIG_TRANSFER_KIND, version: 1, config: { channels: [] } })
  assert(codes(badChannels).includes('bad_channels'), JSON.stringify(badChannels))
  const badId = validateChannelConfigDocument(doc({ 'Bad Channel': {} }))
  assert(codes(badId).includes('bad_channel_id'), JSON.stringify(badId))
  const badType = validateChannelConfigDocument(doc({ qq: { enabled: 'yes', maxReplyChars: 10, allowlist: 'u1', quiet: { start: '25:00', end: '08:00' } } }))
  assert(codes(badType).includes('bad_type') && codes(badType).includes('value_out_of_range') && codes(badType).includes('bad_quiet'), JSON.stringify(badType))
  const unknownField = validateChannelConfigDocument(doc({ qq: { futureFlag: true } }))
  assert(unknownField.ok && unknownField.warnings.some((w) => w.code === 'unknown_field_ignored'), JSON.stringify(unknownField))
  const badDocField = validateChannelConfigDocument({ ...doc({}), checksum: 'x' })
  assert(badDocField.ok && badDocField.warnings.some((w) => w.code === 'unknown_document_field_ignored'), JSON.stringify(badDocField))
})

await check('CT-3 导入 merge：默认强制全局关闭 + 通道干跑', () => {
  const a = mkMind()
  const b = mkMind()
  try {
    setChannelConfig(a.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, allowlist: ['u1'], dailyCap: 33 } } })
    const ex = exportChannelConfig({ db: a.db, nowMs: NOW })
    const im = importChannelConfig({ db: b.db, input: ex.json })
    assert(im.ok && im.strategy === 'merge', JSON.stringify(im))
    assert(im.applied.forcedSafety.includes('enabled') && im.applied.forcedSafety.includes('channels.qq.dryRun'), JSON.stringify(im.applied))
    const cfg = getChannelConfig(b.db)
    assert(cfg.enabled === false, 'global off')
    assert(cfg.channels.qq.enabled === true && cfg.channels.qq.dryRun === true, JSON.stringify(cfg.channels.qq))
    assert(cfg.channels.qq.dailyCap === 33 && cfg.channels.qq.allowlist[0] === 'u1', JSON.stringify(cfg.channels.qq))
    assert(typeof im.config.channels.qq.webhookToken === 'undefined', 'no token')
  } finally { a.close(); b.close() }
})

await check('CT-4 allowLive 显式放行 live 设置', () => {
  const a = mkMind()
  const b = mkMind()
  try {
    setChannelConfig(a.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false } } })
    const ex = exportChannelConfig({ db: a.db, nowMs: NOW })
    const im = importChannelConfig({ db: b.db, input: ex.json, allowLive: true })
    assert(im.ok && im.allowLive === true, JSON.stringify(im))
    const cfg = getChannelConfig(b.db)
    assert(cfg.enabled === true && cfg.channels.qq.dryRun === false, JSON.stringify({ enabled: cfg.enabled, qq: cfg.channels.qq }))
    assert(!im.applied.forcedSafety.includes('enabled'), JSON.stringify(im.applied))
  } finally { a.close(); b.close() }
})

await check('CT-5 未知通道：reject 拒绝 / ignore 跳过并告警', () => {
  const h = mkMind()
  try {
    const rejected = importChannelConfig({ db: h.db, input: doc({ newchan: { enabled: true } }) })
    assert(!rejected.ok && rejected.reason === 'invalid_config', JSON.stringify(rejected))
    assert(codes(rejected).includes('unknown_channel'), JSON.stringify(rejected))
    assert(!('newchan' in getChannelConfig(h.db).channels), 'not persisted')
    const ignored = importChannelConfig({ db: h.db, input: doc({ newchan: { enabled: true }, qq: { dailyCap: 7 } }), unknownChannels: 'ignore' })
    assert(ignored.ok && ignored.warnings.some((w) => w.code === 'unknown_channel_ignored'), JSON.stringify(ignored))
    assert(!('newchan' in getChannelConfig(h.db).channels), 'ignored')
    assert(getChannelConfig(h.db).channels.qq.dailyCap === 7, JSON.stringify(getChannelConfig(h.db).channels.qq))
  } finally { h.close() }
})

await check('CT-6 冲突 error：有差异则拒绝且不写库', () => {
  const h = mkMind()
  try {
    setChannelConfig(h.db, { channels: { qq: { dailyCap: 5 } } })
    const conflict = importChannelConfig({ db: h.db, input: doc({ qq: { dailyCap: 10 } }), conflict: 'error' })
    assert(!conflict.ok && conflict.reason === 'config_conflict', JSON.stringify(conflict))
    assert(conflict.conflicts.some((c) => c.scope === 'channel' && c.channel === 'qq' && c.fields.includes('dailyCap')), JSON.stringify(conflict.conflicts))
    assert(getChannelConfig(h.db).channels.qq.dailyCap === 5, 'unchanged')
    const same = importChannelConfig({ db: h.db, input: doc({ qq: { dailyCap: 5 } }), conflict: 'error' })
    assert(same.ok && same.conflicts.length === 0, JSON.stringify(same))
  } finally { h.close() }
})

await check('CT-7 merge 覆盖冲突值', () => {
  const h = mkMind()
  try {
    setChannelConfig(h.db, { channels: { qq: { dailyCap: 5 } } })
    const im = importChannelConfig({ db: h.db, input: doc({ qq: { dailyCap: 10 } }), conflict: 'merge' })
    assert(im.ok && im.conflicts.length === 0, JSON.stringify(im))
    assert(getChannelConfig(h.db).channels.qq.dailyCap === 10, JSON.stringify(getChannelConfig(h.db).channels.qq))
  } finally { h.close() }
})

await check('CT-8 skip 保留冲突值并记录跳过通道', () => {
  const h = mkMind()
  try {
    setChannelConfig(h.db, { channels: { qq: { dailyCap: 5 } } })
    const im = importChannelConfig({ db: h.db, input: doc({ qq: { dailyCap: 10, autoReply: true } }), conflict: 'skip' })
    assert(im.ok && im.applied.skippedChannels.includes('qq'), JSON.stringify(im.applied))
    assert(im.conflicts.some((c) => c.channel === 'qq' && c.fields.includes('dailyCap')), JSON.stringify(im.conflicts))
    assert(getChannelConfig(h.db).channels.qq.dailyCap === 5, 'kept current')
    assert(getChannelConfig(h.db).channels.qq.autoReply === false, 'whole channel skipped')
    const noConflict = importChannelConfig({ db: h.db, input: doc({ qq: { dailyCap: 5 } }), conflict: 'skip' })
    assert(noConflict.ok && noConflict.applied.channels.includes('qq'), JSON.stringify(noConflict))
  } finally { h.close() }
})

await check('CT-9 replace 全量替换：未出现通道回默认值', () => {
  const h = mkMind()
  try {
    setChannelConfig(h.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, dailyCap: 5 }, wechat: { enabled: true, dailyCap: 9 } } })
    const im = importChannelConfig({ db: h.db, input: doc({ qq: { dailyCap: 10 } }), conflict: 'replace' })
    assert(im.ok && im.strategy === 'replace', JSON.stringify(im))
    const cfg = getChannelConfig(h.db)
    assert(cfg.enabled === false, 'global reset/forced off')
    assert(cfg.channels.qq.dailyCap === 10 && cfg.channels.qq.dryRun === true, JSON.stringify(cfg.channels.qq))
    assert(cfg.channels.wechat.enabled === false && cfg.channels.wechat.dailyCap === 20, JSON.stringify(cfg.channels.wechat))
  } finally { h.close() }
})

await check('CT-10 脱敏导入不覆盖已有 token（merge/replace 都保留）', () => {
  const a = mkMind()
  const b = mkMind()
  try {
    setChannelConfig(a.db, { channels: { qq: { dailyCap: 33 } } })
    setChannelConfig(b.db, { channels: { qq: { webhookToken: 'keep-token-10' } } })
    const ex = exportChannelConfig({ db: a.db, nowMs: NOW })
    const merged = importChannelConfig({ db: b.db, input: ex.json, conflict: 'merge' })
    assert(merged.ok, JSON.stringify(merged))
    assert(getChannelConfig(b.db).channels.qq.webhookToken === 'keep-token-10', 'merge token kept')
    const replaced = importChannelConfig({ db: b.db, input: ex.json, conflict: 'replace' })
    assert(replaced.ok, JSON.stringify(replaced))
    assert(getChannelConfig(b.db).channels.qq.webhookToken === 'keep-token-10', 'replace token kept')
    assert(replaced.applied.preservedTokenChannels.includes('qq'), JSON.stringify(replaced.applied))
  } finally { a.close(); b.close() }
})

await check('CT-11 replace 保留轮换元数据，轮换 token 仍可用', () => {
  const h = mkMind()
  try {
    const rotated = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: 'replace-keep-token-11' })
    assert(rotated.ok, JSON.stringify(rotated))
    const im = importChannelConfig({ db: h.db, input: doc({ bili: { enabled: true } }), conflict: 'replace' })
    assert(im.ok, JSON.stringify(im))
    const cfg = getChannelConfig(h.db)
    assert(cfg.channels.qq.webhookTokenRotated === true, JSON.stringify(cfg.channels.qq))
    assert(cfg.channels.qq.webhookTokenVersion === rotated.version, JSON.stringify(cfg.channels.qq))
    assert(verifyChannelToken(h.db, { channel: 'qq', token: rotated.token, nowMs: NOW + 1 }).ok, 'token still valid')
    const ex = exportChannelConfig({ db: h.db, nowMs: NOW + 1 })
    assert(ex.ok && !ex.json.includes(rotated.token), 'rotation token not exported')
    assert(ex.document.config.channels.qq.webhookTokenSet === true, JSON.stringify(ex.document.config.channels.qq))
  } finally { h.close() }
})

await check('CT-12 明文 token 导入需要显式 allowSecrets', () => {
  const h = mkMind()
  try {
    const denied = importChannelConfig({ db: h.db, input: doc({ qq: { webhookToken: 'imported-secret-12' } }) })
    assert(!denied.ok && denied.reason === 'invalid_config', JSON.stringify(denied))
    assert(codes(denied).includes('secret_import_requires_opt_in'), JSON.stringify(denied))
    assert(getChannelConfig(h.db).channels.qq.webhookToken === undefined, 'not written')
    const allowed = importChannelConfig({ db: h.db, input: doc({ qq: { webhookToken: 'imported-secret-12' } }), allowSecrets: true })
    assert(allowed.ok, JSON.stringify(allowed))
    assert(getChannelConfig(h.db).channels.qq.webhookToken === 'imported-secret-12', 'written')
    assert(redactedQq(allowed).webhookTokenSet === true && !('webhookToken' in redactedQq(allowed)), JSON.stringify(redactedQq(allowed)))
  } finally { h.close() }
})

await check('CT-13 导出→导入→再导出：配置结构一致', () => {
  const a = mkMind()
  const b = mkMind()
  try {
    setChannelConfig(a.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, dailyCap: 33, allowlist: ['u1', 'u2'], quiet: { start: '22:00', end: '07:00' } } } })
    const ex1 = exportChannelConfig({ db: a.db, nowMs: NOW })
    const im = importChannelConfig({ db: b.db, input: ex1.document, allowLive: true })
    assert(im.ok, JSON.stringify(im))
    const ex2 = exportChannelConfig({ db: b.db, nowMs: NOW + 1 })
    assert(JSON.stringify(ex1.document.config) === JSON.stringify(ex2.document.config), JSON.stringify({ a: ex1.document.config, b: ex2.document.config }))
    assert(Object.keys(ex2.document.config.channels).length === CHANNEL_IDS.length, JSON.stringify(Object.keys(ex2.document.config.channels)))
  } finally { a.close(); b.close() }
})

await check('CT-14 重复导入幂等（merge / error）', () => {
  const h = mkMind()
  try {
    const input = doc({ qq: { dailyCap: 12, allowlist: ['u9'] } })
    const first = importChannelConfig({ db: h.db, input })
    const second = importChannelConfig({ db: h.db, input })
    assert(first.ok && second.ok, JSON.stringify({ first: first.ok, second: second.ok }))
    assert(getChannelConfig(h.db).channels.qq.dailyCap === 12, 'stable')
    const third = importChannelConfig({ db: h.db, input, conflict: 'error' })
    assert(third.ok && third.conflicts.length === 0, JSON.stringify(third))
  } finally { h.close() }
})

await check('CT-15 未知字段告警后忽略，不写进配置', () => {
  const h = mkMind()
  try {
    const im = importChannelConfig({ db: h.db, input: doc({ qq: { futureFlag: true, dailyCap: 30 } }) })
    assert(im.ok && im.warnings.some((w) => w.code === 'unknown_field_ignored'), JSON.stringify(im))
    const cfg = getChannelConfig(h.db).channels.qq
    assert(cfg.dailyCap === 30 && cfg.futureFlag === undefined, JSON.stringify(cfg))
  } finally { h.close() }
})

await check('CT-16 新建库导出：默认关闭 + 全通道干跑 + 版本 1', () => {
  const h = mkMind()
  try {
    const ex = exportChannelConfig({ db: h.db, nowMs: NOW })
    assert(ex.ok, JSON.stringify(ex))
    assert(ex.document.version === CONFIG_TRANSFER_VERSION && ex.document.redacted === true, JSON.stringify(ex.document))
    assert(ex.document.config.enabled === false, 'global off')
    for (const id of CHANNEL_IDS) {
      assert(ex.document.config.channels[id]?.dryRun === true, id + ' dryRun')
      assert(ex.document.config.channels[id]?.enabled === false, id + ' disabled')
    }
  } finally { h.close() }
})

await check('CT-17 非法策略 / 非法 JSON / 缺失 db', () => {
  const h = mkMind()
  try {
    assert(importChannelConfig({ db: h.db, input: doc({}), conflict: 'nope' }).reason === 'bad_conflict_strategy', 'conflict')
    assert(importChannelConfig({ db: h.db, input: doc({}), unknownChannels: 'nope' }).reason === 'bad_unknown_channel_strategy', 'unknown')
    const badJson = importChannelConfig({ db: h.db, input: '{not-json' })
    assert(!badJson.ok && badJson.reason === 'invalid_json', JSON.stringify(badJson))
    const badDoc = importChannelConfig({ db: h.db, input: [] })
    assert(!badDoc.ok && badDoc.reason === 'invalid_document', JSON.stringify(badDoc))
    assert(importChannelConfig({ input: doc({}) }).reason === 'missing_db', 'missing db import')
    assert(exportChannelConfig({}).reason === 'missing_db', 'missing db export')
    // 兼容 db-first 调用
    assert(exportChannelConfig(h.db).ok, 'export db-first')
    const dbFirst = importChannelConfig(h.db, doc({ qq: { dailyCap: 11 } }))
    assert(dbFirst.ok && getChannelConfig(h.db).channels.qq.dailyCap === 11, JSON.stringify(dbFirst))
    const dbFirstOpts = importChannelConfig(h.db, { input: doc({ qq: { dailyCap: 12 } }), conflict: 'merge' })
    assert(dbFirstOpts.ok && getChannelConfig(h.db).channels.qq.dailyCap === 12, JSON.stringify(dbFirstOpts))
  } finally { h.close() }
})

await check('CT-18 replace 空文档：回到默认但保留 token', () => {
  const h = mkMind()
  try {
    setChannelConfig(h.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, dailyCap: 5, webhookToken: 'empty-replace-token-18' } } })
    const im = importChannelConfig({ db: h.db, input: doc({}), conflict: 'replace' })
    assert(im.ok, JSON.stringify(im))
    const cfg = getChannelConfig(h.db)
    assert(cfg.enabled === false, 'global off')
    assert(cfg.channels.qq.dailyCap === 20 && cfg.channels.qq.enabled === false && cfg.channels.qq.dryRun === true, JSON.stringify(cfg.channels.qq))
    assert(cfg.channels.qq.webhookToken === 'empty-replace-token-18', 'token preserved')
  } finally { h.close() }
})

await check('CT-19 轮换 / 导出 / 导入 / 校验全程不触发网络', () => {
  const h = mkMind()
  const original = globalThis.fetch
  let called = false
  try {
    globalThis.fetch = () => { called = true; throw new Error('network_forbidden') }
    const rotated = rotateChannelToken(h.db, { channel: 'qq', nowMs: NOW, token: 'offline-token-rotation-19' })
    assert(rotated.ok, JSON.stringify(rotated))
    assert(verifyChannelToken(h.db, { channel: 'qq', token: rotated.token, nowMs: NOW + 1 }).ok, 'verify offline')
    const ex = exportChannelConfig({ db: h.db, nowMs: NOW })
    assert(ex.ok, JSON.stringify(ex))
    const im = importChannelConfig({ db: h.db, input: ex.json, conflict: 'merge' })
    assert(im.ok, JSON.stringify(im))
    assert(validateChannelConfigDocument(ex.document).ok, 'validate offline')
    assert(called === false, 'fetch must not be called')
  } finally { globalThis.fetch = original; h.close() }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
