#!/usr/bin/env node
/** P2-2：压缩不重复、不超长。 */
import { compactText } from '../../lib/sem/compress.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const s = compactText('今天很累。今天很累。先歇会儿。', { maxChars: 80 })
  assert(s === '今天很累。先歇会儿。', s)
  const long = compactText('啊'.repeat(300), { maxChars: 50 })
  assert([...long].length === 50 && long.endsWith('…'), JSON.stringify(long))
  pass += 1; console.log('- ✅ P2-2 文本压缩')
} catch (e) { fail += 1; console.log('- ❌ P2-2：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
