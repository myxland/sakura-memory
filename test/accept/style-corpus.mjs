#!/usr/bin/env node
/** v69 公开语料 → 风格画像（Tieba 离线桩）。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { learnStyleFromTieba } from '../../lib/learn/style-corpus.js'
import { getStyleProfile } from '../../lib/self/style-store.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  const html = '<div>我才不要呢。</div><div>你管我嘛。</div><div>诶——真的假的！</div><div>好啦好啦。</div>'
  const fetchImpl = async () => ({ ok: true, text: async () => html })
  const r = await learnStyleFromTieba(m, { url: 'https://tieba.baidu.com/p/1', fetchImpl })
  if (!r.ok) throw new Error(JSON.stringify(r))
  const p = getStyleProfile(m)
  if (!p || p.samples < 3) throw new Error('profile=' + JSON.stringify(p))
  pass += 1; console.log('- ✅ SC-1 Tieba 语料 → 风格画像')
} catch (e) { fail += 1; console.log('- ❌ SC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
