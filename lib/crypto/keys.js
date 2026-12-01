/**
 * 密钥：KEK 与摘要密钥。
 *
 * 设计依据：v4.0 §5.10（KEK 包裹每条载荷的 DEK，KEK 不进数据目录、不进备份；
 * 摘要密钥独立于 KEK，但必须随「凭据迁移包」迁移）、§10.6（档③ 凭据迁移包：
 * 独立口令、短期有效）、§12.5（密钥丢失即不可恢复，不提供后门）。
 *
 * 偏离（DEVIATIONS D-005）：设计写「OS 凭据库（DPAPI/Keychain/Secret Service）」，
 * 本实现用「数据目录之外、权限 0600 的 keystore 目录」。原因：纯 Node 无跨平台凭据库。
 * 风险：拿到该文件即拿到密钥——因此它必须与备份分开存放、且不得随包迁移；
 * 换机时必须显式导出「凭据迁移包」。
 *
 * 关键约束：
 * - 绝不在数据目录内创建密钥文件（会随备份泄露）。
 * - 摘要密钥独立轮换；删除载荷时**不轮换** KEK（§5.10，避免旧包未删数据一起失效）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto'
import { ensureDir, statSafe, writeAtomic } from '../util/atomic.js'
import { randomKeyHex } from '../util/hash.js'
import { ulid } from '../util/ids.js'
import { keystoreDir, assertKeystoreOutsideDataDir } from '../sys/paths.js'

const KDF = Object.freeze({ N: 16384, r: 8, p: 1, keylen: 32, maxmem: 64 * 1024 * 1024 })

function keyFile(ksDir, name) {
  return path.join(ksDir, `${name}.v1.json`)
}

function validHex32(hex) {
  return typeof hex === 'string' && /^[0-9a-f]{64}$/.test(hex)
}

/**
 * 读取或创建一把密钥。
 * @param {string} name 'kek' | 'digest'
 * @param {{ksDir?: string, dataDir?: string}} [opts]
 * @returns {{keyId:string, keyHex:string, createdAt:string, created:boolean}}
 */
export function loadOrCreateKey(name, opts = {}) {
  const ksDir = path.resolve(opts.ksDir ?? keystoreDir())
  if (opts.dataDir) {
    const check = assertKeystoreOutsideDataDir(opts.dataDir, ksDir)
    if (!check.ok) throw new Error(`keys: ${check.reason}`)
  }
  ensureDir(ksDir)
  const file = keyFile(ksDir, name)
  const st = statSafe(file)
  if (st && st.isFile()) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (!validHex32(raw.keyHex)) throw new Error('密钥格式非法')
      return { keyId: raw.keyId, keyHex: raw.keyHex, createdAt: raw.createdAt, created: false }
    } catch (error) {
      throw new Error(`keys: ${file} 损坏（${error.message}）；密钥不可恢复，不提供后门`)
    }
  }
  const rec = {
    version: 1,
    keyId: `k_${ulid().slice(-10).toLowerCase()}`,
    keyHex: randomKeyHex(32),
    createdAt: new Date().toISOString(),
    purpose: name,
  }
  writeAtomic(file, JSON.stringify(rec, null, 2) + '\n', { mode: 0o600 })
  return { keyId: rec.keyId, keyHex: rec.keyHex, createdAt: rec.createdAt, created: true }
}

export function getKek(opts = {}) {
  return loadOrCreateKey('kek', opts)
}

export function getDigestKey(opts = {}) {
  return loadOrCreateKey('digest', opts)
}

/**
 * 检查密钥是否可用（不创建）。
 * @returns {{kek:boolean, digest:boolean, ksDir:string}}
 */
export function keysStatus(opts = {}) {
  const ksDir = path.resolve(opts.ksDir ?? keystoreDir())
  return {
    ksDir,
    kek: Boolean(statSafe(keyFile(ksDir, 'kek'))),
    digest: Boolean(statSafe(keyFile(ksDir, 'digest'))),
  }
}

/**
 * 导出凭据迁移包（§10.6 档③）：独立口令 + AES-256-GCM + scrypt。
 * @param {{ksDir?: string, password: string}} args
 */
export function exportCredentialPackage(args) {
  const { password } = args
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('凭据迁移包口令至少 8 位（§10.6）')
  }
  const ksDir = path.resolve(args.ksDir ?? keystoreDir())
  const kek = loadOrCreateKey('kek', { ksDir })
  const digest = loadOrCreateKey('digest', { ksDir })
  const plaintext = JSON.stringify({ kek: { keyId: kek.keyId, keyHex: kek.keyHex }, digest: { keyId: digest.keyId, keyHex: digest.keyHex } })
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(password, salt, KDF.keylen, { N: KDF.N, r: KDF.r, p: KDF.p, maxmem: KDF.maxmem })
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    kind: 'dsh-mind-credentials',
    version: 1,
    createdAt: new Date().toISOString(),
    kdf: { name: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, salt: salt.toString('base64') },
    cipher: { name: 'aes-256-gcm', iv: iv.toString('base64'), tag: tag.toString('base64') },
    ciphertext: ct.toString('base64'),
    note: '仅用于换机迁移密钥；不可放入备份包；用后即焚',
  }
}

/**
 * 导入凭据迁移包。
 * @param {{ksDir?: string, password: string, pkg: object, force?: boolean}} args
 */
export function importCredentialPackage(args) {
  const { password, pkg } = args
  if (!pkg || pkg.kind !== 'dsh-mind-credentials') throw new Error('不是凭据迁移包')
  if (typeof password !== 'string' || password.length < 8) throw new Error('口令至少 8 位')
  const ksDir = path.resolve(args.ksDir ?? keystoreDir())
  const existing = keysStatus({ ksDir })
  if ((existing.kek || existing.digest) && !args.force) {
    throw new Error('本机已存在密钥；导入会覆盖。需显式 force（并请先备份 keystore）')
  }
  const kdf = pkg.kdf || {}
  const salt = Buffer.from(kdf.salt, 'base64')
  const key = scryptSync(password, salt, KDF.keylen, { N: kdf.N || KDF.N, r: kdf.r || KDF.r, p: kdf.p || KDF.p, maxmem: KDF.maxmem })
  const iv = Buffer.from(pkg.cipher.iv, 'base64')
  const tag = Buffer.from(pkg.cipher.tag, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  let plaintext
  try {
    plaintext = Buffer.concat([decipher.update(Buffer.from(pkg.ciphertext, 'base64')), decipher.final()]).toString('utf8')
  } catch {
    throw new Error('口令错误或迁移包已损坏')
  }
  const parsed = JSON.parse(plaintext)
  ensureDir(ksDir)
  writeAtomic(keyFile(ksDir, 'kek'), JSON.stringify({ version: 1, purpose: 'kek', createdAt: new Date().toISOString(), ...parsed.kek }, null, 2) + '\n', { mode: 0o600 })
  writeAtomic(keyFile(ksDir, 'digest'), JSON.stringify({ version: 1, purpose: 'digest', createdAt: new Date().toISOString(), ...parsed.digest }, null, 2) + '\n', { mode: 0o600 })
  return { ok: true, ksDir }
}

/** 测试辅助：删除密钥库（仅测试与显式重置使用） */
export function __wipeKeystore(ksDir) {
  const dir = path.resolve(ksDir)
  for (const name of ['kek', 'digest']) {
    try {
      fs.unlinkSync(keyFile(dir, name))
    } catch {
      /* ignore */
    }
  }
}

export const __internals = { KDF, keyFile }
