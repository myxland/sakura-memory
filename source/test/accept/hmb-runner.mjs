#!/usr/bin/env node
/** v47 HMB runner 库测试。 */
import { chapterChunks, ingestChapters, retrieveSix } from '../../lib/eval/hmb.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('HMB-1 章节切块', () => {
  const c = chapterChunks('## 第一章 初见\n苹果\n## 第二章 再会\n香蕉')
  assert(c.length === 2 && c[0].chapter.includes('第一章') && c[1].text.includes('香蕉'), JSON.stringify(c))
})

check('HMB-2 写入+检索', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hmb-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = ingestChapters(m, chapterChunks('## 第2章 巧合还是阴谋\n陈默 在求知园 老人称巨子与他同名'))
    assert(r.ok && r.stored > 0, JSON.stringify(r))
    const q = retrieveSix(m, '第2章「巧合还是阴谋」 · 陈默 · 求知园 · 老人称巨子与他同名 · 震惊 · 《工程控制论》')
    assert(q.ok && q.injected.length > 0, JSON.stringify(q).slice(0, 300))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
