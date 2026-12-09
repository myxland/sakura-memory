#!/usr/bin/env node
/** §16.5-1b：旧备份 + 未保留旧 KEK，目标内容不可读。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { getKek, getDigestKey } from '../../lib/crypto/keys.js'
import { writePayload, readPayload } from '../../lib/crypto/payload.js'
import { createBackup } from '../../lib/port/backup.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oldkey-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const oldKek = getKek({ ksDir: path.join(root, 'k') })
  const oldDigest = getDigestKey({ ksDir: path.join(root, 'k') })
  const w = writePayload({ dataDir: m.dataDir, text: '旧密钥加密的正文', sensitivity: 'personal', kek: oldKek, digestKey: oldDigest })
  assert(w.ok, JSON.stringify(w))
  const b = createBackup({ dataDir: m.dataDir, destRoot: path.join(root, 'b') })
  assert(b.ok, JSON.stringify(b))
  // 新机器：只有新 KEK，没有旧 KEK
  const newKs = path.join(root, 'k2')
  const newKek = getKek({ ksDir: newKs })
  assert(newKek.keyId !== oldKek.keyId, 'KEK 必须不同')
  const read = readPayload({ dataDir: b.dir, ref: w.payload_ref, hash: w.hash, kek: newKek, digestKey: oldDigest })
  assert(!read.ok && read.reason === 'key', JSON.stringify(read))
  pass += 1; console.log('- ✅ OLDKEY-1 旧备份/新 KEK 不可读')
} catch (e) { fail += 1; console.log('- ❌ OLDKEY-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
