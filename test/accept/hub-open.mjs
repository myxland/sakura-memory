#!/usr/bin/env node
/** v70 回归：情绪/风格入口必须用 card id 打开详情，不能传卡片对象。 */
import fs from 'node:fs'
import path from 'node:path'

const src = fs.readFileSync(path.resolve('client.js'), 'utf8')
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  assert(/onOpen:\s*\(c\)\s*=>\s*\{[^}]*setCardDetail\(c\.id\)/.test(src), '情绪/风格入口没有 setCardDetail(c.id)')
  assert(/onOpen:\s*\(c\)\s*=>\s*\{[^}]*loadCardDetail\(c\.id\)/.test(src), '情绪/风格入口没有 loadCardDetail(c.id)')
  assert(!/onOpen:\s*\(c\)\s*=>\s*\{[^}]*setCardDetail\(c\)/.test(src), '仍存在 setCardDetail(c)')
  pass += 1; console.log('- ✅ HUB-1 情绪/风格入口使用 card id')
} catch (e) { fail += 1; console.log('- ❌ HUB-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
