/**
 * L2 票据/凭证协议 v1：六项绑定 + 签名 + 一次性挑战。
 *
 * 设计依据：v4.0 §16.5-12（分别篡改签名、core/实例/备份绑定、challenge、版本、epoch
 * 都必须被拒；过期与旧 epoch 不得交接；备份自带公钥或验证标记不能改变信任根）、
 * §16.5-13（完整性与最新性不同：必须带 revision 与链头）、
 * §5.10 L2 档（签名票据 + 屏障 + revision）。
 *
 * 约束：
 * - 载荷字段顺序固定（canonicalJson），签名覆盖全部字段。
 * - 校验是**同步**的（Ed25519 verify 同步），因此恢复流程可以保持同步：
 *   网络取回凭证是异步的，验凭证是同步的。
 * - 期望值（core/boot/backup/challenge/version/最小 epoch/公钥）必须由**调用方**提供，
 *   绝不从被验证对象里读取——否则等于让嫌疑人自己出无罪证明。
 */

import { sign as cryptoSign } from 'node:crypto'
import { canonicalJson, canonicalHash } from '../../util/hash.js'
import { verifySignature } from './keys.js'

export const TICKET_VERSION = 1
export const DEFAULT_TTL_MS = 5 * 60 * 1000

/** 六项绑定字段（缺任何一项都不算合格票据） */
export const BINDINGS = Object.freeze(['sid', 'core', 'boot', 'backup', 'challenge', 'appv'])

/**
 * 构造票据载荷。
 * @param {{
 *   serviceId:string, core:string, boot:string, backup:string, challenge:string,
 *   appVersion:string, epoch:number, revision:number, nowMs?:number, ttlMs?:number
 * }} input
 */
export function buildTicket(input) {
  const now = input.nowMs ?? Date.now()
  const ttl = input.ttlMs ?? DEFAULT_TTL_MS
  return {
    v: TICKET_VERSION,
    sid: input.serviceId,
    core: input.core,
    boot: input.boot,
    backup: input.backup,
    challenge: input.challenge,
    appv: input.appVersion,
    epoch: Number(input.epoch),
    rev: Number(input.revision),
    iat: now,
    exp: now + ttl,
  }
}

/** 用私钥对载荷签名 */
export function signTicket(payload, privateKeyPem) {
  const sig = cryptoSign(null, Buffer.from(canonicalJson(payload), 'utf8'), privateKeyPem)
  return { payload, sig: sig.toString('base64') }
}

/**
 * 校验票据（同步）。
 * @param {{ticket:{payload:object, sig:string}, publicKeyB64:string, expect:{
 *   core:string, boot?:string|null, backup?:string|null, challenge?:string|null,
 *   appVersion?:string, minEpoch?:number, nowMs?:number, usedNonces?:Set<string>|string[]
 * }}} args
 * @returns {{ok:boolean, reason:string, payload?:object}}
 */
export function verifyTicket(args) {
  const { ticket, publicKeyB64, expect = {} } = args
  if (!ticket || !ticket.payload || typeof ticket.sig !== 'string') return { ok: false, reason: 'malformed' }
  const p = ticket.payload
  const now = expect.nowMs ?? Date.now()

  // 0 版本
  if (p.v !== TICKET_VERSION) return { ok: false, reason: 'version_unsupported' }

  // 1 签名（信任根来自调用方传入的公钥）
  if (!verifySignature(p, ticket.sig, publicKeyB64)) return { ok: false, reason: 'bad_signature' }

  // 2 六项绑定必须齐备且完全一致
  for (const field of BINDINGS) {
    if (p[field] === undefined || p[field] === null || p[field] === '') return { ok: false, reason: `missing_binding:${field}` }
  }
  if (p.sid !== expect.serviceId && expect.serviceId !== undefined) return { ok: false, reason: 'service_mismatch' }
  if (expect.core !== undefined && p.core !== expect.core) return { ok: false, reason: 'core_mismatch' }
  if (expect.boot !== undefined && expect.boot !== null && p.boot !== expect.boot) return { ok: false, reason: 'instance_mismatch' }
  if (expect.backup !== undefined && expect.backup !== null && p.backup !== expect.backup) {
    return { ok: false, reason: 'backup_mismatch' }
  }
  if (expect.challenge !== undefined && expect.challenge !== null && p.challenge !== expect.challenge) {
    return { ok: false, reason: 'challenge_mismatch' }
  }
  if (expect.appVersion !== undefined && p.appv !== expect.appVersion) return { ok: false, reason: 'app_version_mismatch' }

  // 3 过期
  if (!Number.isFinite(p.exp) || now > p.exp) return { ok: false, reason: 'expired' }

  // 4 epoch（吊销 / 轮换后旧票据作废）
  if (Number.isFinite(expect.minEpoch) && Number(p.epoch) < Number(expect.minEpoch)) {
    return { ok: false, reason: 'epoch_too_old' }
  }

  // 5 一次性（防重放）
  //    - challenge 一次性用于换票（由服务端在发放票据时消费）
  //    - 票据一次性用于使用（按载荷指纹登记）
  const usedChallenges = expect.usedNonces instanceof Set ? expect.usedNonces : new Set(expect.usedNonces ?? [])
  if (expect.checkChallengeReplay !== false && p.challenge && usedChallenges.has(p.challenge)) {
    return { ok: false, reason: 'replayed_challenge' }
  }
  const usedTickets = expect.usedTickets instanceof Set ? expect.usedTickets : new Set(expect.usedTickets ?? [])
  if (usedTickets.has(canonicalHash(p))) return { ok: false, reason: 'ticket_reused' }

  return { ok: true, reason: 'ok', payload: p }
}

/**
 * 校验「凭证」（attestation）：服务对「当前 revision + 链头」的签名声明。
 * 恢复流程用这个做新鲜性判定（同步）。
 * @param {{attestation:{payload:object,sig:string}, publicKeyB64:string, expect:object}} args
 */
export function verifyAttestationSync(args) {
  const { attestation, publicKeyB64, expect = {} } = args
  if (!attestation) return { ok: false, reason: 'no_attestation' }
  const p = attestation.payload
  if (!p || typeof attestation.sig !== 'string') return { ok: false, reason: 'malformed' }
  if (p.v !== TICKET_VERSION) return { ok: false, reason: 'version_unsupported' }
  if (!verifySignature(p, attestation.sig, publicKeyB64)) return { ok: false, reason: 'bad_signature' }
  const now = expect.nowMs ?? Date.now()
  if (Number.isFinite(p.exp) && now > p.exp) return { ok: false, reason: 'expired' }
  if (expect.core !== undefined && p.core !== expect.core) return { ok: false, reason: 'core_mismatch' }
  if (expect.boot !== undefined && expect.boot !== null && p.boot !== expect.boot) return { ok: false, reason: 'instance_mismatch' }
  if (expect.backup !== undefined && expect.backup !== null && p.backup !== expect.backup) {
    return { ok: false, reason: 'backup_mismatch' }
  }
  if (Number.isFinite(expect.minEpoch) && Number(p.epoch) < Number(expect.minEpoch)) {
    return { ok: false, reason: 'epoch_too_old' }
  }
  if (Number.isFinite(expect.minRevision) && Number(p.rev) < Number(expect.minRevision)) {
    return { ok: false, reason: 'revision_behind' }
  }
  return { ok: true, reason: 'ok', payload: p }
}
