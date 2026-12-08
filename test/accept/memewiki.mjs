#!/usr/bin/env node
/** v70 梗百科：查询/注入只给一条。 */
import { extractMemeQuery, lookupMeme, memeBrief, searchMeme, memeToneBrief } from '../../lib/learn/memewiki.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  assert(extractMemeQuery('00后剪辑是什么梗？') === '00后剪辑', 'extract')
  const row = lookupMeme('00后剪辑')
  assert(row && row.title === '00后剪辑', 'lookup')
  const brief = memeBrief('00后剪辑是什么意思')
  assert(brief.includes('[梗百科]') && brief.includes('00后剪辑'), brief.slice(0, 120))
  assert(memeBrief('今天天气一般') === '', 'no false positive')
  assert(searchMeme('00后剪辑').ok, 'tool')
  assert(memeToneBrief(10).includes('很低') && memeToneBrief(90).includes('偏高'), 'tone')
  pass += 1; console.log('- ✅ MEME-1 梗百科查询/注入')
} catch (e) { fail += 1; console.log('- ❌ MEME-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
