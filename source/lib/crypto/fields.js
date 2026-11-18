/**
 * 字段级加密（§12.6）：与 `sem/store.js` 同一格式（enc:v1:GCM），供人物档案等旁路表复用。
 *
 * 约束：
 * - 只加密值本身；表结构、键名、时间不加密；
 * - 解密失败返回 null（不抛），由调用方决定如何降级；
 * - 无 KEK 时 `decField` 返回 null，**不得**把密文当明文返回。
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export const ENC_PREFIX = 'enc:v1:'

export function encField(text, kek) {
  if (!kek?.keyHex) throw new Error('encField 需要 KEK')
  const key = Buffer.from(kek.keyHex, 'hex')
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()])
  const tag = c.getAuthTag()
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`
}

export function decField(value, kek) {
  if (typeof value !== 'string' || !value.startsWith(ENC_PREFIX)) return value
  if (!kek?.keyHex) return null
  const [, , ivB64, tagB64, ctB64] = value.split(':')
  const key = Buffer.from(kek.keyHex, 'hex')
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'))
    d.setAuthTag(Buffer.from(tagB64, 'base64'))
    return Buffer.concat([d.update(Buffer.from(ctB64, 'base64')), d.final()]).toString('utf8')
  } catch {
    return null
  }
}
