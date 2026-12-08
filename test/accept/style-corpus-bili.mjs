#!/usr/bin/env node
/** v69 B站公开评论 → 风格画像（离线桩）。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { learnStyleFromBili } from '../../lib/learn/style-corpus.js'
import { getStyleProfile } from '../../lib/self/style-store.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scb-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  const fetchImpl = async (url) => {
    if (String(url).includes('/x/web-interface/view')) {
      return { ok: true, json: async () => ({ code: 0, data: { aid: 1, bvid: 'BV1xx', title: '测试视频', desc: '', owner: { name: 'up' }, stat: {}, pages: [] } }) }
    }
    return {
      ok: true,
      json: async () => ({
        code: 0,
        data: {
          page: { count: 2, num: 1, size: 8 },
          replies: [
            { rpid: 1, content: { message: '我才不要呢。' }, member: { uname: 'a' }, replies: [] },
            { rpid: 2, content: { message: '你管我嘛。' }, member: { uname: 'b' }, replies: [] },
            { rpid: 3, content: { message: '诶——真的假的！' }, member: { uname: 'c' }, replies: [] },
          ],
        },
      }),
    }
  }
  const r = await learnStyleFromBili(m, { bvid: 'BV1xx', limit: 8, fetchImpl })
  if (!r.ok) throw new Error(JSON.stringify(r))
  const p = getStyleProfile(m)
  if (!p || p.samples < 3) throw new Error('profile=' + JSON.stringify(p))
  pass += 1; console.log('- ✅ SCB-1 B站评论 → 风格画像')
} catch (e) { fail += 1; console.log('- ❌ SCB-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
