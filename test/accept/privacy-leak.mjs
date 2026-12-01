#!/usr/bin/env node
/** T22 隐私泄漏：秘密门控 + 敏感脱敏。 */
import { privacyAllowsSecrets, privacyAllowsBoundaries, redactMemoryItem } from '../../lib/self/privacy-settings.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('LEAK-1 ask 不自动注入秘密', () => {
  assert(privacyAllowsSecrets({ secretAccess: 'ask' }) === false, 'ask')
  assert(privacyAllowsSecrets({ secretAccess: 'owner' }) === true, 'owner')
  assert(privacyAllowsSecrets({ secretAccess: 'all' }) === true, 'all')
})
check('LEAK-2 敏感记忆脱敏', () => {
  const m = { id: 'm1', gist: '他怕黑', quote: '别笑他', title: '秘密', sensitivity: 'sensitive' }
  const r = redactMemoryItem(m, { redactSensitive: true })
  assert(r.gist === '[已脱敏]' && r.quote === null && r.title === '[已脱敏]', JSON.stringify(r))
  assert(redactMemoryItem(m, { redactSensitive: false }).gist === '他怕黑', 'off')
})
check('LEAK-3 普通记忆不动 / 边界开关', () => {
  const m = { id: 'm2', gist: '今天下雨', sensitivity: 'normal' }
  assert(redactMemoryItem(m, { redactSensitive: true }).gist === '今天下雨', 'normal')
  assert(privacyAllowsBoundaries({ showBoundaries: false }) === false, 'off')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
