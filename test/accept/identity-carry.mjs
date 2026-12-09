#!/usr/bin/env node
/** P0：身份携带三分/证据、导入报告、一次性交接页 ≤400 字。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { exportIdentity, importIdentity, handoverBrief } from '../../lib/persona/identity.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'idcarry-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const ex = exportIdentity({ db: m.db, identity: { name: '小樱', form: '你', taboos: ['别提考试'] }, nowMs: Date.now() })
  assert(ex.ok && ex.bundle.identity.name === '小樱', JSON.stringify(ex.bundle?.identity))
  assert(ex.bundle.excludes?.memories === true && ex.bundle.excludes?.credentials === true, '身份包不得含记忆/凭据')
  assert(ex.bundle.digest, '应有摘要')
  const im = importIdentity({ db: m.db, bundle: ex.bundle, nowMs: Date.now() })
  assert(im.ok && im.report?.importId, JSON.stringify(im))
  assert(im.report.candidates >= 1, JSON.stringify(im.report))
  const brief = handoverBrief({ quotes: ['最后一句', '倒数第二句', '更早'], openLoops: ['还欠一封信'], keyLine: '别催她' })
  assert(brief.ok && brief.chars <= 400, JSON.stringify(brief))
  assert(brief.text.includes('最后两句') && brief.text.includes('还挂着'), brief.text)
  pass += 1; console.log('- ✅ IDCARRY-1 身份导出/导入报告/交接页')
} catch (e) { fail += 1; console.log('- ❌ IDCARRY-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
