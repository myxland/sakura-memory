#!/usr/bin/env node
/** v70 纯文本降级：QQ/微信不出现 Markdown 星号。 */
import { toPlainText } from '../../lib/channels/plain-text.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const out = toPlainText('# 标题\n**重点** 和 *斜体* 还有 `code`\n- 一\n- 二')
  assert(!out.includes('**') && !out.includes('`') && !out.startsWith('#'), out)
  assert(out.includes('重点') && out.includes('· 一'), out)
  assert(toPlainText('普通聊天') === '普通聊天', 'plain')
  pass += 1; console.log('- ✅ TEXT-1 纯文本降级')
} catch (e) { fail += 1; console.log('- ❌ TEXT-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
