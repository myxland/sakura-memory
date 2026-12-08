#!/usr/bin/env node
/** v70 组合情绪：只出语气，不报组合名。 */
import { comboHits, comboBrief } from '../../lib/self/emotion-combos.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const hits = comboHits({ happy: 80, curious: 70, trust: 80 }, { min: 35 })
  assert(hits.length > 0, 'no hits')
  assert(hits.some((x) => x.id === 'sweet' || x.id === 'energized'), JSON.stringify(hits))
  const brief = comboBrief(hits)
  assert(brief.startsWith('【语气】'), brief)
  for (const h of hits) assert(!brief.includes(h.id), 'brief 不应报英文 id')
  assert(comboBrief([]) === '', 'empty')
  pass += 1; console.log('- ✅ COMBO-1 组合情绪语气')
} catch (e) { fail += 1; console.log('- ❌ COMBO-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
