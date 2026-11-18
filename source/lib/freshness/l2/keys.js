/**
 * L2 服务端签名密钥（Ed25519）。
 *
 * 设计依据：v4.0 §5.10 L2 档（签名票据、票据不可转移/不可重放）、§16.5-12
 * （备份内自带公钥或验证成功标记**不能**改变信任根）。
 *
 * 约束：
 * - 私钥只存在**数据目录之外**的 keystore 目录（0600），永不进备份、永不进数据目录。
 * - 公钥可公开；信任根是宿主/用户显式钉住的那份公钥，不是被验证对象自带的那份。
 * - 换机时 L2 状态与密钥一起留在旧机（见 D-022），不随备份迁移。
 */

import fs from 'node:fs'
import path from 'node:path'
import { generateKeyPairSync, createPublicKey, verify as cryptoVerify } from 'node:crypto'
import { ensureDir, statSafe, writeAtomic } from '../../util/atomic.js'
import { ulid } from '../../util/ids.js'
import { canonicalJson } from '../../util/hash.js'
import { assertKeystoreOutsideDataDir } from '../../sys/paths.js'

const FILE = 'l2-signing.v1.json'

/**
 * 读取或创建 L2 签名密钥。
 * @param {{ksDir:string, dataDir?:string}} args
 * @returns {{keyId:string, publicKeyB64:string, privateKeyPem:string, created:boolean}}
 */
export function loadOrCreateSigningKey(args) {
  const ksDir = path.resolve(args.ksDir)
  if (args.dataDir) {
    const check = assertKeystoreOutsideDataDir(args.dataDir, ksDir)
    if (!check.ok) throw new Error(`l2/keys: ${check.reason}`)
  }
  ensureDir(ksDir)
  const file = path.join(ksDir, FILE)
  const st = statSafe(file)
  if (st && st.isFile()) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!raw.publicKeyB64 || !raw.privateKeyPem) throw new Error('l2/keys: 密钥文件损坏（无法恢复，需重新初始化服务）')
    return { keyId: raw.keyId, publicKeyB64: raw.publicKeyB64, privateKeyPem: raw.privateKeyPem, created: false }
  }
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const rec = {
    version: 1,
    keyId: `l2k_${ulid().slice(-10).toLowerCase()}`,
    alg: 'ed25519',
    publicKeyB64: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    createdAt: new Date().toISOString(),
  }
  writeAtomic(file, JSON.stringify(rec, null, 2) + '\n', { mode: 0o600 })
  return { keyId: rec.keyId, publicKeyB64: rec.publicKeyB64, privateKeyPem: rec.privateKeyPem, created: true }
}

/**
 * 校验票据签名。
 * @param {object} payload 票据载荷
 * @param {string} sigB64 签名（base64）
 * @param {string} publicKeyB64 SPKI DER 的 base64
 * @returns {boolean}
 */
export function verifySignature(payload, sigB64, publicKeyB64) {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyB64, 'base64'), format: 'der', type: 'spki' })
    return cryptoVerify(null, Buffer.from(canonicalJson(payload), 'utf8'), key, Buffer.from(sigB64, 'base64'))
  } catch {
    return false
  }
}

export const __internals = { FILE }
