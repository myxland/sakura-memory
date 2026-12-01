#!/usr/bin/env node
/** 外部内容安全（Q6）：贴吧 HTML 里的脚本/标签不得进入正文。 */
import { parseThread, parseForum } from '../../lib/world/tieba.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('INJECT-1', '贴吧 HTML 脚本/标签被剥离', async () => {
  const html = '<h1 class="core_title_txt">标题</h1><div class="d_post_content">正文<script>alert(1)</script><img src=x onerror=alert(2)>结束</div>'
  const t = parseThread(html)
  assert(!t.body.includes('alert(') && !t.body.includes('<script'), '正文仍含脚本：' + t.body)
  assert(t.body.includes('正文') && t.body.includes('结束'), '正文丢失：' + t.body)
  assert(!t.body.includes('<img'), '标签未剥离')
  const forum = parseForum('<div data-field="{&quot;id&quot;:&quot;123&quot;,&quot;title&quot;:&quot;标题<script>alert(3)</script>&quot;}"></div>')
  assert(forum.length === 1 && !forum[0].title.includes('alert('), '列表标题：' + JSON.stringify(forum))
  return '剥离'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 外部内容安全（SEC）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
