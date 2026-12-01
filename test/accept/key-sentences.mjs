#!/usr/bin/env node
/** v50 关键句/话题索引。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { keySentences, searchKeySentences, topics } from '../../lib/sem/key-sentences.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('KS-1 关键句提取', () => {
  const k = keySentences('陈默走进房间。门自动关上了。信用点是 0。外面下着雨。', { limit: 3 })
  assert(k.length === 3, JSON.stringify(k))
  assert(k.every((x) => x.sentence.length >= 6), 'len')
})

check('KS-2 写入/搜索/话题', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ks-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    m.memory.remember({ text: '陈默走进房间。门自动关上了。信用点是 0。', origin: 'imported', chapter: '第一章' })
    const r = searchKeySentences(m.db, '信用点', { limit: 5 })
    assert(r.length >= 1 && r[0].sentence.includes('信用点'), JSON.stringify(r))
    const t = topics(m.db)
    assert(t.some((x) => x.topic === '第一章'), JSON.stringify(t))
    const re = m.memory.recall({ query: '信用点', k: 5, keyRerank: true })
    assert(re.data.hits[0]?.keySentence?.sentence?.includes('信用点'), JSON.stringify(re.data.hits[0]?.keySentence))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
