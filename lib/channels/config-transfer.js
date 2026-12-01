/**
 * v42 通道配置导入/导出（库层）。
 *
 * 目标：把 `channels.config.v1` 变成可搬移、可校验、可脱敏的版本化 JSON。
 *
 * 语义：
 * - 导出固定带 `kind` / `version` / `exportedAt` / `redacted:true`；
 * - **不导出明文 token**；token 只保留 `webhookTokenSet` / `webhookTokenRotated` 等元数据，
 *   需要迁移 token 时走 `token-rotation.js` 的轮换流程；
 * - 导入先做结构/类型/范围校验，失败返回 `invalid_config` + 错误列表，不写入；
 * - 未知通道默认 `reject`，可选 `ignore`（跳过并给 warning）；
 * - 冲突策略：`merge`（默认）/ `replace` / `skip` / `error`；
 * - 安全默认：除非显式 `allowLive:true`，导入后全局外发保持关闭、每个导入通道强制 `dryRun:true`；
 * - 导入密文 token 需要显式 `allowSecrets:true`，否则报错；
 * - 本文件不发起任何网络请求。
 */
import {
  CHANNEL_IDS,
  getChannelConfig,
  redactChannelConfig,
  replaceChannelConfig,
  setChannelConfig,
} from './policy.js'

export const CONFIG_TRANSFER_KIND = 'dsh-mind.channels.config'
export const CONFIG_TRANSFER_VERSION = 1
export const SUPPORTED_CONFIG_VERSIONS = Object.freeze([1])
export const CONFLICT_STRATEGIES = Object.freeze(['merge', 'replace', 'skip', 'error'])
export const UNKNOWN_CHANNEL_STRATEGIES = Object.freeze(['reject', 'ignore'])

const CHANNEL_RE = /^[a-z][a-z0-9_-]{0,31}$/
const QUIET_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const MAX_CHANNELS = 50
const MAX_ALLOWLIST = 200
const MAX_ALLOWLIST_ITEM = 128
const MAX_SECRET_CHARS = 512

const FIELD_RULES = Object.freeze({
  enabled: { type: 'boolean' },
  dryRun: { type: 'boolean' },
  autoReply: { type: 'boolean' },
  autoDrain: { type: 'boolean' },
  blockFabrication: { type: 'boolean' },
  qualityGate: { type: 'boolean' },
  maxReplyChars: { type: 'int', min: 20, max: 2000 },
  contextChars: { type: 'int', min: 0, max: 8000 },
  dailyCap: { type: 'int', min: 1, max: 1000 },
  allowlist: { type: 'stringList' },
  quiet: { type: 'quiet' },
  webhookToken: { type: 'secret' },
  webhookTokenRotated: { type: 'boolean' },
  webhookTokenVersion: { type: 'int', min: 1, max: 1000000 },
  webhookTokenRotatedAt: { type: 'string', max: 40 },
})

const SECRET_FIELDS = new Set(['webhookToken'])
const COMPARE_FIELDS = Object.keys(FIELD_RULES).filter((field) => !SECRET_FIELDS.has(field) && field !== 'webhookTokenSet')

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj ?? {}, key)

function issue(errors, code, path, detail = null) {
  errors.push({ code, path, ...(detail == null ? {} : { detail }) })
}

function parseDocument(input) {
  if (typeof input !== 'string') {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: 'invalid_document' }
    return { ok: true, document: input }
  }
  try {
    const parsed = JSON.parse(input)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, reason: 'invalid_document' }
    return { ok: true, document: parsed }
  } catch {
    return { ok: false, reason: 'invalid_json' }
  }
}

function validateValue(rule, value, path, errors, { allowSecrets = false } = {}) {
  if (!rule) return undefined
  if (rule.type === 'boolean') {
    if (typeof value !== 'boolean') { issue(errors, 'bad_type', path, 'boolean_required'); return undefined }
    return value
  }
  if (rule.type === 'int') {
    if (typeof value !== 'number' || !Number.isInteger(value)) { issue(errors, 'bad_type', path, 'integer_required'); return undefined }
    if (value < rule.min || value > rule.max) { issue(errors, 'value_out_of_range', path, `${rule.min}..${rule.max}`); return undefined }
    return value
  }
  if (rule.type === 'string') {
    if (typeof value !== 'string') { issue(errors, 'bad_type', path, 'string_required'); return undefined }
    if (value.length > rule.max) { issue(errors, 'value_too_long', path, `max ${rule.max}`); return undefined }
    return value
  }
  if (rule.type === 'stringList') {
    if (!Array.isArray(value)) { issue(errors, 'bad_type', path, 'array_required'); return undefined }
    if (value.length > MAX_ALLOWLIST) { issue(errors, 'value_too_long', path, `max ${MAX_ALLOWLIST} items`); return undefined }
    const out = []
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i]
      const itemPath = `${path}[${i}]`
      if (typeof item !== 'string') { issue(errors, 'bad_type', itemPath, 'string_required'); continue }
      const trimmed = item.trim()
      if (!trimmed) { issue(errors, 'empty_value', itemPath); continue }
      if (trimmed.length > MAX_ALLOWLIST_ITEM) { issue(errors, 'value_too_long', itemPath, `max ${MAX_ALLOWLIST_ITEM}`); continue }
      if (/[\u0000-\u001f\u007f]/.test(trimmed)) { issue(errors, 'bad_value', itemPath); continue }
      if (!out.includes(trimmed)) out.push(trimmed)
    }
    return out
  }
  if (rule.type === 'quiet') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) { issue(errors, 'bad_type', path, 'object_required'); return undefined }
    const out = {}
    for (const key of ['start', 'end']) {
      const time = value[key]
      if (typeof time !== 'string' || !QUIET_RE.test(time)) { issue(errors, 'bad_quiet', `${path}.${key}`, 'HH:MM required'); continue }
      out[key] = time
    }
    return Object.keys(out).length === 2 ? out : undefined
  }
  if (rule.type === 'secret') {
    if (typeof value !== 'string') { issue(errors, 'bad_type', path, 'string_required'); return undefined }
    if (value.length > MAX_SECRET_CHARS) { issue(errors, 'value_too_long', path, `max ${MAX_SECRET_CHARS}`); return undefined }
    if (/[\u0000-\u001f\u007f]/.test(value)) { issue(errors, 'bad_value', path); return undefined }
    if (value && !allowSecrets) { issue(errors, 'secret_import_requires_opt_in', path); return undefined }
    return value || undefined
  }
  return undefined
}

/**
 * 校验并归一化导入文档（不写库）。
 * @returns {{ok:boolean, reason?:string, document?:object, errors?:object[], warnings?:object[]}}
 */
export function validateChannelConfigDocument(input, { unknownChannels = 'reject', allowSecrets = false } = {}) {
  const parsed = parseDocument(input)
  if (!parsed.ok) return { ok: false, reason: parsed.reason, errors: [], warnings: [] }
  if (!UNKNOWN_CHANNEL_STRATEGIES.includes(unknownChannels)) {
    return { ok: false, reason: 'bad_unknown_channel_strategy', errors: [], warnings: [] }
  }
  const doc = parsed.document
  const errors = []
  const warnings = []

  if (doc.kind !== CONFIG_TRANSFER_KIND) {
    issue(errors, doc.kind === undefined ? 'missing_kind' : 'bad_kind', 'kind', CONFIG_TRANSFER_KIND)
  }
  if (doc.version === undefined) issue(errors, 'missing_version', 'version')
  else if (!Number.isInteger(doc.version)) issue(errors, 'bad_version', 'version', 'integer_required')
  else if (!SUPPORTED_CONFIG_VERSIONS.includes(doc.version)) issue(errors, 'unsupported_version', 'version', SUPPORTED_CONFIG_VERSIONS.join(','))

  const config = doc.config
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    issue(errors, config === undefined ? 'missing_config' : 'bad_config', 'config', 'object_required')
  }

  const normalized = { channels: {} }
  if (config && typeof config === 'object' && !Array.isArray(config)) {
    if (has(config, 'enabled')) {
      if (typeof config.enabled !== 'boolean') issue(errors, 'bad_type', 'config.enabled', 'boolean_required')
      else normalized.enabled = config.enabled
    }
    if (has(config, 'autoDrain')) {
      if (typeof config.autoDrain !== 'boolean') issue(errors, 'bad_type', 'config.autoDrain', 'boolean_required')
      else normalized.autoDrain = config.autoDrain
    }
    if (has(config, 'channels')) {
      if (!config.channels || typeof config.channels !== 'object' || Array.isArray(config.channels)) {
        issue(errors, 'bad_channels', 'config.channels', 'object_required')
      } else {
        const entries = Object.entries(config.channels)
        if (entries.length > MAX_CHANNELS) issue(errors, 'too_many_channels', 'config.channels', `max ${MAX_CHANNELS}`)
        for (const [rawId, value] of entries) {
          const id = String(rawId).trim().toLowerCase()
          const path = `config.channels.${id || rawId}`
          if (!id || !CHANNEL_RE.test(id)) { issue(errors, 'bad_channel_id', path); continue }
          if (!CHANNEL_IDS.includes(id)) {
            if (unknownChannels === 'reject') { issue(errors, 'unknown_channel', path, 'not in CHANNEL_IDS'); continue }
            warnings.push({ code: 'unknown_channel_ignored', path })
            continue
          }
          if (!value || typeof value !== 'object' || Array.isArray(value)) { issue(errors, 'bad_channel_config', path, 'object_required'); continue }
          const channel = {}
          for (const [field, rule] of Object.entries(FIELD_RULES)) {
            if (!has(value, field)) continue
            const normalizedValue = validateValue(rule, value[field], `${path}.${field}`, errors, { allowSecrets })
            if (normalizedValue !== undefined) channel[field] = normalizedValue
          }
          for (const field of Object.keys(value)) {
            if (field === 'webhookTokenSet') continue
            if (!has(FIELD_RULES, field)) warnings.push({ code: 'unknown_field_ignored', path: `${path}.${field}` })
          }
          normalized.channels[id] = channel
        }
      }
    }
  }
  for (const key of Object.keys(config && typeof config === 'object' ? config : {})) {
    if (!['enabled', 'autoDrain', 'channels'].includes(key)) warnings.push({ code: 'unknown_config_field_ignored', path: `config.${key}` })
  }
  for (const key of Object.keys(doc)) {
    if (!['kind', 'version', 'app', 'exportedAt', 'redacted', 'config', 'meta', 'warnings'].includes(key)) {
      warnings.push({ code: 'unknown_document_field_ignored', path: key })
    }
  }

  if (errors.length) return { ok: false, reason: 'invalid_config', errors, warnings }
  return {
    ok: true,
    document: { kind: CONFIG_TRANSFER_KIND, version: CONFIG_TRANSFER_VERSION, config: normalized },
    errors: [],
    warnings,
  }
}

/**
 * 导出脱敏配置。明文导出被明确禁用；token 迁移请走轮换服务。
 * @returns {{ok:boolean, document?:object, json?:string, reason?:string}}
 */
export function exportChannelConfig(first = {}, second = {}) {
  // 兼容 `exportChannelConfig(db, opts)` 与 `exportChannelConfig({ db, ... })` 两种调用。
  const args = first && typeof first.prepare === 'function' ? { ...second, db: first } : first
  const { db, redact = true, nowMs } = args ?? {}
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  if (redact !== true) return { ok: false, reason: 'plaintext_export_disabled' }
  const config = getChannelConfig(db)
  const document = {
    kind: CONFIG_TRANSFER_KIND,
    version: CONFIG_TRANSFER_VERSION,
    app: 'dsh-mind',
    exportedAt: nowIso(nowMs),
    redacted: true,
    config: redactChannelConfig(config),
    meta: {
      knownChannels: [...CHANNEL_IDS],
      format: 'channels.config',
    },
  }
  return { ok: true, document, json: JSON.stringify(document, null, 2) }
}

/** 单字段比较：quiet 归一化后按 start/end 比，其余按 JSON 值比。 */
function sameValue(a, b) {
  if (a === b) return true
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (has(a, 'start') || has(a, 'end') || has(b, 'start') || has(b, 'end')) return a.start === b.start && a.end === b.end
    return JSON.stringify(a) === JSON.stringify(b)
  }
  return false
}

function diffChannel(current, incoming) {
  const fields = []
  for (const field of COMPARE_FIELDS) {
    if (!has(incoming, field)) continue
    if (!sameValue(current?.[field], incoming[field])) fields.push(field)
  }
  return fields
}

function preserveTokenFields(target, current) {
  if (target.webhookToken) return target
  for (const key of ['webhookToken', 'webhookTokenRotated', 'webhookTokenVersion', 'webhookTokenRotatedAt']) {
    if (current?.[key] !== undefined && current[key] !== '') target[key] = current[key]
  }
  return target
}

function buildReplaceConfig(safe, current) {
  const next = { channels: {} }
  if (has(safe, 'enabled')) next.enabled = safe.enabled
  if (has(safe, 'autoDrain')) next.autoDrain = safe.autoDrain
  for (const [id, channel] of Object.entries(safe.channels)) next.channels[id] = { ...channel }
  for (const id of CHANNEL_IDS) {
    const target = next.channels[id] ?? {}
    preserveTokenFields(target, current.channels?.[id] ?? {})
    if (Object.keys(target).length) next.channels[id] = target
  }
  return next
}

/**
 * 导入配置。
 *
 * @param {object} db
 * @param {object|string} args.input 版本化 JSON（对象或字符串）
 * @param {'merge'|'replace'|'skip'|'error'} [args.conflict='merge']
 * @param {'reject'|'ignore'} [args.unknownChannels='reject']
 * @param {boolean} [args.allowLive=false] 显式允许导入 live 设置；默认强制关闭外发 + dryRun
 * @param {boolean} [args.allowSecrets=false] 显式允许导入明文 webhookToken
 * @param {number} [args.nowMs]
 */
function normalizeImportArgs(first, second) {
  if (!first || typeof first.prepare !== 'function') return first ?? {}
  const optionKeys = ['input', 'conflict', 'unknownChannels', 'allowLive', 'allowSecrets', 'nowMs']
  const isOptions = second && typeof second === 'object' && !Array.isArray(second) &&
    optionKeys.some((key) => Object.prototype.hasOwnProperty.call(second, key))
  return isOptions ? { ...second, db: first } : { db: first, input: second }
}

export function importChannelConfig(first = {}, second = {}) {
  // 兼容 `importChannelConfig({ db, input })`、`importChannelConfig(db, opts)`、
  // `importChannelConfig(db, document)` 三种调用。
  const args = normalizeImportArgs(first, second)
  const { db, input, conflict = 'merge', unknownChannels = 'reject', allowLive = false, allowSecrets = false, nowMs } = args ?? {}
  if (!db || typeof db.prepare !== 'function') return { ok: false, reason: 'missing_db' }
  if (!CONFLICT_STRATEGIES.includes(conflict)) return { ok: false, reason: 'bad_conflict_strategy', allowed: [...CONFLICT_STRATEGIES] }
  if (!UNKNOWN_CHANNEL_STRATEGIES.includes(unknownChannels)) return { ok: false, reason: 'bad_unknown_channel_strategy', allowed: [...UNKNOWN_CHANNEL_STRATEGIES] }

  const validation = validateChannelConfigDocument(input, { unknownChannels, allowSecrets })
  if (!validation.ok) return { ok: false, reason: validation.reason, errors: validation.errors, warnings: validation.warnings }
  const incoming = validation.document.config
  const current = getChannelConfig(db)
  const warnings = [...validation.warnings]
  const forcedSafety = []

  const safe = { channels: {} }
  if (has(incoming, 'enabled')) {
    if (allowLive) safe.enabled = incoming.enabled
    else {
      safe.enabled = false
      if (incoming.enabled === true) forcedSafety.push('enabled')
    }
  }
  if (has(incoming, 'autoDrain')) {
    if (allowLive) safe.autoDrain = incoming.autoDrain
    else {
      safe.autoDrain = false
      if (incoming.autoDrain === true) forcedSafety.push('autoDrain')
    }
  }
  for (const [id, value] of Object.entries(incoming.channels)) {
    const channel = { ...value }
    if (!allowLive) {
      if (channel.dryRun !== true) forcedSafety.push(`channels.${id}.dryRun`)
      channel.dryRun = true
    }
    safe.channels[id] = channel
  }

  const conflicts = []
  if (conflict === 'error' || conflict === 'skip') {
    const topFields = []
    for (const field of ['enabled', 'autoDrain']) {
      if (has(safe, field) && !sameValue(current[field], safe[field])) topFields.push(field)
    }
    if (topFields.length) conflicts.push({ scope: 'global', fields: topFields })
    for (const [id, channel] of Object.entries(safe.channels)) {
      const fields = diffChannel(current.channels?.[id] ?? {}, channel)
      if (fields.length) conflicts.push({ scope: 'channel', channel: id, fields })
    }
  }
  if (conflict === 'error' && conflicts.length) {
    return { ok: false, reason: 'config_conflict', conflicts, warnings }
  }

  const skipped = new Set(conflicts.filter((item) => item.scope === 'channel').map((item) => item.channel))
  const skipGlobal = conflicts.some((item) => item.scope === 'global')
  let applied = { channels: [], global: [], forcedSafety: [...new Set(forcedSafety)], skippedChannels: [...skipped], preservedTokenChannels: [] }
  let result

  if (conflict === 'replace') {
    const next = buildReplaceConfig(safe, current)
    for (const id of CHANNEL_IDS) {
      if (current.channels?.[id]?.webhookToken && !safe.channels[id]?.webhookToken) applied.preservedTokenChannels.push(id)
    }
    result = replaceChannelConfig(db, next)
    applied.channels = Object.keys(safe.channels)
    applied.global = ['enabled', 'autoDrain'].filter((field) => has(safe, field))
  } else {
    const patch = { channels: {} }
    if (!skipGlobal) {
      for (const field of ['enabled', 'autoDrain']) if (has(safe, field)) patch[field] = safe[field]
    }
    for (const [id, channel] of Object.entries(safe.channels)) {
      if (conflict === 'skip' && skipped.has(id)) continue
      patch.channels[id] = channel
      if (current.channels?.[id]?.webhookToken && !channel.webhookToken) applied.preservedTokenChannels.push(id)
    }
    applied.channels = Object.keys(patch.channels)
    applied.global = skipGlobal ? [] : ['enabled', 'autoDrain'].filter((field) => has(patch, field))
    const hasPatch = applied.channels.length > 0 || applied.global.length > 0
    result = hasPatch ? setChannelConfig(db, patch) : { ok: true, config: current }
  }

  if (!result.ok) return { ok: false, reason: 'apply_failed', detail: result.reason, warnings }
  return {
    ok: true,
    strategy: conflict,
    unknownChannels,
    allowLive: allowLive === true,
    applied,
    conflicts,
    warnings,
    config: redactChannelConfig(getChannelConfig(db)),
  }
}
