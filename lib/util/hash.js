/**
 * 摘要与规范化：哈希/带密钥摘要/稳定序列化。
 *
 * 设计依据：v4.0 §5.10（载荷 hash 与「带密钥摘要」）、§5.2（payload_hash 对账）、
 * 附录 E.1（未知字段宽容但字段语义变更要升版本）。
 *
 * 约束：
 * - 规范化 JSON 必须逐字节稳定（键排序、无空格、数字规范化），否则链式哈希与
 *   payload_hash 无法复现。
 * - 敏感短文本使用带密钥摘要（HMAC），密钥不进入数据包（§5.10）。
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export function sha256Hex(input) {
  const h = createHash('sha256')
  h.update(typeof input === 'string' ? Buffer.from(input, 'utf8') : input)
  return h.digest('hex')
}

export function hmacHex(keyHex, input) {
  const key = typeof keyHex === 'string' ? Buffer.from(keyHex, 'hex') : keyHex
  const h = createHmac('sha256', key)
  h.update(typeof input === 'string' ? Buffer.from(input, 'utf8') : input)
  return h.digest('hex')
}

/**
 * 稳定序列化：递归按键名排序、剔除 undefined、数字保留原值。
 * 不处理循环引用（调用方保证无环）。
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('canonicalJson: 遇到非有限数字')
      return JSON.stringify(value)
    }
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
  const body = keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')
  return `{${body}}`
}

export function canonicalHash(value) {
  return sha256Hex(canonicalJson(value))
}

/**
 * 带密钥摘要：`v1:<keyId>:<hex>`。
 * 无密钥时返回 null（调用方必须显式处理「不可校验」，不得回退明文哈希）。
 */
export function keyedDigest(value, key) {
  if (!key || !key.keyHex) return null
  const id = key.keyId || 'k0'
  const hex = hmacHex(key.keyHex, typeof value === 'string' ? value : canonicalJson(value))
  return `v1:${id}:${hex}`
}

/**
 * 校验带密钥摘要。
 * 返回 'ok' | 'mismatch' | 'unverifiable'（密钥缺失/版本未知）
 */
export function verifyKeyedDigest(value, digest, key) {
  if (typeof digest !== 'string') return 'unverifiable'
  const m = /^v1:([^:]+):([0-9a-f]{64})$/.exec(digest)
  if (!m) return 'unverifiable'
  if (!key || !key.keyHex) return 'unverifiable'
  if (key.keyId && key.keyId !== m[1]) return 'unverifiable'
  const expected = keyedDigest(value, { keyHex: key.keyHex, keyId: m[1] })
  if (!expected) return 'unverifiable'
  const a = Buffer.from(expected.split(':')[2], 'hex')
  const b = Buffer.from(m[2], 'hex')
  if (a.length !== b.length) return 'mismatch'
  return timingSafeEqual(a, b) ? 'ok' : 'mismatch'
}

/** 随机密钥（hex） */
export function randomKeyHex(bytes = 32) {
  return randomBytes(bytes).toString('hex')
}

/** 短指纹（诊断用，不可用于安全判断） */
export function fingerprint(value) {
  return sha256Hex(typeof value === 'string' ? value : canonicalJson(value)).slice(0, 12)
}
