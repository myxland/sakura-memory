#!/usr/bin/env node
/** v47 章节感知召回 + n±1 邻接。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('CH-1 章节过滤', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    m.memory.remember({ text: '第一章 苹果很甜', origin: 'imported', chapter: '第一章 初见', sourceRef: 'doc1', chunkIndex: 0 })
    m.memory.remember({ text: '第二章 香蕉很香', origin: 'imported', chapter: '第二章 再会', sourceRef: 'doc1', chunkIndex: 1 })
    const a = m.memory.recall({ query: '苹果', chapter: '第一章 初见', k: 5 })
    const b = m.memory.recall({ query: '苹果', chapter: '第二章 再会', k: 5 })
    assert(a.data.hits.length === 1, JSON.stringify(a.data.hits))
    assert(b.data.hits.length === 0, JSON.stringify(b.data.hits))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('CH-2 n±1 邻接', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    for (let i = 0; i < 5; i += 1) m.memory.remember({ text: '第' + (i + 1) + '块 关键线索' + (i === 2 ? ' 苹果' : ''), origin: 'imported', chapter: '第一章 初见', sourceRef: 'doc2', chunkIndex: i })
    const a = m.memory.recall({ query: '苹果', chapter: '第一章 初见', k: 3, expandNeighbors: true })
    assert(a.data.hits.length >= 3, JSON.stringify(a.data.hits.map((x) => x.detail)))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
