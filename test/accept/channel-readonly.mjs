#!/usr/bin/env node
/** v37.5 贴吧/NGA 只读 fixture。 */
import { createTiebaAdapter, createNgaAdapter, stripHtml } from '../../lib/channels/read-only.js'

let pass = 0;
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const fake = async () => ({ ok: true, text: async () => '<html><body><h1>标题</h1><p>正文&nbsp;一</p><script>x</script></body></html>' })

await check('READ-1 HTML 清洗', () => {
  const t = stripHtml('<b>标题</b><p>正文&nbsp;一</p><script>bad</script>')
  assert(t === '标题 正文 一', t)
})
await check('READ-2 贴吧/NGA 只读', async () => {
  const t = await createTiebaAdapter({ fetchImpl: fake }).read({ url: 'https://tieba.baidu.com/p/1' })
  assert(t.ok && t.text.includes('标题'), JSON.stringify(t))
  const n = await createNgaAdapter({ fetchImpl: fake }).read({ url: 'https://bbs.nga.cn/read.php?tid=1' })
  assert(n.ok && n.text.includes('正文'), JSON.stringify(n))
})
await check('READ-3 不发帖', async () => {
  const a = createTiebaAdapter({ fetchImpl: fake })
  assert(a.capabilities.read && !a.capabilities.send, 'caps')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
