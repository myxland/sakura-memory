/**
 * 载荷仓：正文外置 + 每载荷一把 DEK + 删除即删文件。
 *
 * 设计依据：v4.0 §5.10（事件行只存元数据；删除=删载荷文件，事件行不改；
 * 加密载荷用 DEK 包裹于 KEK；明文载荷同样是独立文件）、§12.6（静态保护边界）。
 *
 * 关键约束：
 * - 事件行**永不**含正文（明文/密文都不行）——正文只能通过 payload_ref 定位。
 * - 删除只作用于该条（删 .bin/.enc + .dek），**不轮换 KEK**。
 * - 摘要用带密钥摘要（HMAC）；密钥缺失时返回 unverifiable，**不得**回退明文哈希当通过。
 */

import fs from 'node:fs'
import path from 'node:path'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { ensureDir, statSafe, writeAtomic, removeFileSync } from '../util/atomic.js'
import { keyedDigest, verifyKeyedDigest, sha256Hex } from '../util/hash.js'
import { ulid } from '../util/ids.js'
import { PAYLOAD } from '../constants.js'
import { layout } from '../sys/paths.js'

/** 需要加密的敏感级别 */
const SENSITIVE = new Set(['personal', 'sensitive', 'restricted'])

export function newPayloadId(nowMs = Date.now()) {
  return `p_${ulid(nowMs).toLowerCase()}`
}

export function payloadPaths(dataDir, ref) {
  const L = layout(dataDir)
  return {
    plain: path.join(L.payloads, `${ref}.bin`),
    enc: path.join(L.payloads, `${ref}.enc`),
    dek: path.join(L.payloads, `${ref}.dek`),
  }
}

function shouldEncrypt(sensitivity, mode) {
  if (mode === 'all') return true
  if (mode === 'off') return false
  return SENSITIVE.has(String(sensitivity || 'normal'))
}

/**
 * 写入载荷。
 * @param {{
 *   dataDir: string, text: string, sensitivity?: string,
 *   mode?: 'sensitive'|'all'|'off', kek?: {keyId:string,keyHex:string}|null,
 *   digestKey?: {keyId:string,keyHex:string}|null, ref?: string
 * }} args
 * @returns {{ok:true, payload_ref:string, kind:'plain'|'enc', hash:string|null, bytes:number}
 *          | {ok:false, error:string}}
 */
export function writePayload(args) {
  const { dataDir, text } = args
  if (typeof text !== 'string') return { ok: false, error: 'text 必须是字符串' }
  const mode = args.mode ?? PAYLOAD.encryptMode
  const sensitivity = args.sensitivity ?? 'normal'
  const ref = args.ref ?? newPayloadId()
  const P = payloadPaths(dataDir, ref)
  ensureDir(path.dirname(P.plain))

  // §5.10：敏感短文本必须用带密钥摘要；缺密钥时**失败**，不得静默降级为明文哈希
  const isSensitive = SENSITIVE.has(String(sensitivity))
  if (isSensitive && !args.digestKey) {
    return { ok: false, error: '敏感载荷需要摘要密钥（HMAC）；缺少时不得回退明文哈希（§5.10）' }
  }
  const hash = args.digestKey ? keyedDigest(text, args.digestKey) : sha256Hex(text)

  if (!shouldEncrypt(sensitivity, mode)) {
    writeAtomic(P.plain, text, { mode: 0o600 })
    return { ok: true, payload_ref: ref, kind: 'plain', hash, bytes: Buffer.byteLength(text) }
  }

  if (!args.kek) {
    return { ok: false, error: '需要加密但缺少 KEK（不得降级为明文）' }
  }
  const dek = randomBytes(PAYLOAD.dekBytes)
  const iv = randomBytes(PAYLOAD.ivBytes)
  const cipher = createCipheriv(PAYLOAD.kekAlg, dek, iv)
  const ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  writeAtomic(P.enc, Buffer.concat([iv, tag, ct]), { mode: 0o600 })

  // 用 KEK 包裹 DEK
  const kekBytes = Buffer.from(args.kek.keyHex, 'hex')
  const wIv = randomBytes(PAYLOAD.ivBytes)
  const wCipher = createCipheriv(PAYLOAD.kekAlg, kekBytes, wIv)
  const wrapped = Buffer.concat([wCipher.update(dek), wCipher.final()])
  const wTag = wCipher.getAuthTag()
  const dekFile = {
    version: 1,
    kek_key_id: args.kek.keyId,
    alg: PAYLOAD.kekAlg,
    iv: wIv.toString('base64'),
    tag: wTag.toString('base64'),
    wrapped_dek: wrapped.toString('base64'),
    created_at: new Date().toISOString(),
  }
  writeAtomic(P.dek, JSON.stringify(dekFile) + '\n', { mode: 0o600 })
  return { ok: true, payload_ref: ref, kind: 'enc', hash, bytes: ct.length }
}

/**
 * 读取载荷并校验摘要。
 * @returns {{ok:true, text:string, verify:'ok'|'mismatch'|'unverifiable', kind:'plain'|'enc'}
 *          | {ok:false, reason:'missing'|'key'|'corrupt', error:string}}
 */
export function readPayload(args) {
  const { dataDir, ref } = args
  if (!ref) return { ok: false, reason: 'missing', error: '缺少 payload_ref' }
  const P = payloadPaths(dataDir, ref)
  const plainSt = statSafe(P.plain)
  const encSt = statSafe(P.enc)
  let text
  let kind
  if (plainSt && plainSt.isFile()) {
    kind = 'plain'
    text = fs.readFileSync(P.plain, 'utf8')
  } else if (encSt && encSt.isFile()) {
    kind = 'enc'
    if (!args.kek) return { ok: false, reason: 'key', error: '缺少 KEK，无法解密' }
    const dekSt = statSafe(P.dek)
    if (!dekSt || !dekSt.isFile()) return { ok: false, reason: 'key', error: '缺少包裹的 DEK' }
    let dekFile
    try {
      dekFile = JSON.parse(fs.readFileSync(P.dek, 'utf8'))
    } catch {
      return { ok: false, reason: 'corrupt', error: 'DEK 文件损坏' }
    }
    if (dekFile.kek_key_id && args.kek.keyId && dekFile.kek_key_id !== args.kek.keyId) {
      return { ok: false, reason: 'key', error: `DEK 由另一把 KEK 包裹（${dekFile.kek_key_id}）` }
    }
    let dek
    try {
      const kekBytes = Buffer.from(args.kek.keyHex, 'hex')
      const d = createDecipheriv(PAYLOAD.kekAlg, kekBytes, Buffer.from(dekFile.iv, 'base64'))
      d.setAuthTag(Buffer.from(dekFile.tag, 'base64'))
      dek = Buffer.concat([d.update(Buffer.from(dekFile.wrapped_dek, 'base64')), d.final()])
    } catch {
      return { ok: false, reason: 'key', error: 'KEK 解不开 DEK（密钥不匹配或密钥已失效）' }
    }
    const buf = fs.readFileSync(P.enc)
    const iv = buf.subarray(0, PAYLOAD.ivBytes)
    const tag = buf.subarray(PAYLOAD.ivBytes, PAYLOAD.ivBytes + PAYLOAD.tagBytes)
    const ct = buf.subarray(PAYLOAD.ivBytes + PAYLOAD.tagBytes)
    try {
      const d = createDecipheriv(PAYLOAD.kekAlg, dek, iv)
      d.setAuthTag(tag)
      text = Buffer.concat([d.update(ct), d.final()]).toString('utf8')
    } catch {
      return { ok: false, reason: 'corrupt', error: '载荷被篡改或损坏（GCM 校验失败）' }
    }
  } else {
    return { ok: false, reason: 'missing', error: '载荷不存在（可能是合法删除，见墓碑）' }
  }

  let verify = 'unverifiable'
  if (args.hash) {
    if (args.digestKey) verify = verifyKeyedDigest(text, args.hash, args.digestKey)
    else if (/^[0-9a-f]{64}$/.test(args.hash)) verify = sha256Hex(text) === args.hash ? 'ok' : 'mismatch'
    if (/^v1:/.test(String(args.hash)) && verify !== 'ok') {
      return { ok: false, reason: 'integrity_key', error: 'blocked: no-integrity-key', verify, kind }
    }
  }
  return { ok: true, text, verify, kind }
}

/**
 * 删除载荷（删 .bin/.enc/.dek）。幂等；**不**轮换 KEK。
 * @returns {{ok:boolean, removed:string[]}}
 */
export function deletePayload(dataDir, ref) {
  const P = payloadPaths(dataDir, ref)
  const removed = []
  for (const [k, p] of Object.entries(P)) {
    if (statSafe(p)) {
      if (removeFileSync(p)) removed.push(k)
    }
  }
  return { ok: removed.length > 0, removed }
}

/** 载荷是否存在（不读取内容） */
export function payloadExists(dataDir, ref) {
  const P = payloadPaths(dataDir, ref)
  return Boolean(statSafe(P.plain) || statSafe(P.enc))
}

/** 列出载荷仓内所有文件（诊断/容量统计） */
export function listPayloadFiles(dataDir) {
  const L = layout(dataDir)
  try {
    return fs.readdirSync(L.payloads)
  } catch {
    return []
  }
}

export const __internals = { shouldEncrypt, SENSITIVE }
