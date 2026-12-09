#!/usr/bin/env node
/** §16.5-20：摘要密钥缺失/错误时，载荷不可读，不静默放行。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { getKek, getDigestKey } from '../../lib/crypto/keys.js'
import { writePayload, readPayload } from '../../lib/crypto/payload.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'intkey-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const kek = getKek({ ksDir: m.keystore })
  const digestKey = getDigestKey({ ksDir: m.keystore })
  const w = writePayload({ dataDir: m.dataDir, text: '敏感正文', sensitivity: 'personal', kek, digestKey })
  assert(w.ok && w.hash.startsWith('v1:'), JSON.stringify(w))
  const noKey = readPayload({ dataDir: m.dataDir, ref: w.payload_ref, hash: w.hash, kek })
  assert(!noKey.ok && noKey.reason === 'integrity_key' && String(noKey.error).includes('no-integrity-key'), JSON.stringify(noKey))
  const wrong = readPayload({ dataDir: m.dataDir, ref: w.payload_ref, hash: w.hash, kek, digestKey: { keyId: 'wrong', keyHex: '00'.repeat(32) } })
  assert(!wrong.ok && wrong.reason === 'integrity_key', JSON.stringify(wrong))
  const good = readPayload({ dataDir: m.dataDir, ref: w.payload_ref, hash: w.hash, kek, digestKey })
  assert(good.ok && good.text === '敏感正文' && good.verify === 'ok', JSON.stringify(good))
  pass += 1; console.log('- ✅ INTKEY-1 摘要密钥缺失/错误阻断')
} catch (e) { fail += 1; console.log('- ❌ INTKEY-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
