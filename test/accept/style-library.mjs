#!/usr/bin/env node
/** v70 风格库：入库过滤、按来源检索、只给口气参考。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ingestStyleSamples, retrieveStyleSamples, listStyleSources } from '../../lib/self/style-library.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const r = ingestStyleSamples(m, { source: 'tieba:测试吧', samples: [
    { text: '这也太真实了吧', likes: 30 },
    { text: '笑死，根本绷不住', likes: 20 },
    { text: 'https://spam.example', likes: 99 },
    { text: '顶', likes: 100 },
  ] })
  assert(r.ok && r.added === 2, JSON.stringify(r))
  const refs = retrieveStyleSamples(m, { source: 'tieba:测试吧', query: '太真实了', n: 3 })
  assert(refs.ok && refs.refs.length === 2, JSON.stringify(refs))
  assert(refs.refs[0].text.includes('真实'), 'topical ranking')
  const src = listStyleSources(m)
  assert(src.length === 1 && src[0].count === 2, JSON.stringify(src))
  pass += 1; console.log('- ✅ LIB-1 风格库入库/检索')
} catch (e) { fail += 1; console.log('- ❌ LIB-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
