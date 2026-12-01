#!/usr/bin/env node
/** 贴吧适配 + 外出审核队列（OUT）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { parseForum, parseThread, fetchForum, fetchThread, parseThreadReplies, fetchThreadReplies, classifyReplyTone } from '../../lib/world/tieba.js'
import { parseGroupTopics, fetchGroup } from '../../lib/world/douban.js'
import { readOutingSettings, writeOutingSettings, recordItem, listItems, createDraft, listDrafts, decideDraft } from '../../lib/world/outing.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

const FORUM_HTML = `
<ul class="thread_list">
<li class="j_thread_list" data-field="{&quot;id&quot;:123456,&quot;title&quot;:&quot;今天下雨了&quot;,&quot;author_name&quot;:&quot;路人甲&quot;,&quot;reply_num&quot;:12}">
  <a href="/p/123456" class="j_th_tit">今天下雨了</a>
</li>
<li class="j_thread_list" data-field="{&quot;id&quot;:654321,&quot;title&quot;:&quot;有人一起看书吗&quot;,&quot;author_name&quot;:&quot;乙&quot;,&quot;reply_num&quot;:3}">
  <a href="/p/654321" class="j_th_tit">有人一起看书吗</a>
</li>
</ul>`

const THREAD_HTML = `<html><head><title>今天下雨了_贴吧</title></head><body>
<h1 class="core_title_txt">今天下雨了</h1>
<div class="d_post_content">下雨天适合待在家里看书。<br>你们呢？</div>
</body></html>`

function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'out-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('OUT-1', '解析吧列表与帖子首楼', async () => {
  const items = parseForum(FORUM_HTML)
  eq(items.length, 2, '两帖')
  eq(items[0].tid, '123456', 'tid')
  eq(items[0].title, '今天下雨了', '标题')
  eq(items[0].replyCount, 12, '回复数')
  const th = parseThread(THREAD_HTML)
  eq(th.title, '今天下雨了', '帖子标题')
  assert(th.body.includes('看书'), '正文')
  return '解析正常'
})

await check('OUT-2', 'fetchForum 使用注入的 fetch', async () => {
  const fake = async () => ({ ok: true, text: async () => FORUM_HTML })
  const r = await fetchForum('测试吧', { fetchImpl: fake })
  assert(r.ok && r.items.length === 2, '抓取结果')
  return '抓取适配'
})

await check('OUT-3', '开关默认：外出关/发言关/审核开', async () => {
  const e = env()
  const s = readOutingSettings(e.db)
  eq(s.enabled, false, '外出关')
  eq(s.posting, false, '发言关')
  eq(s.review, true, '审核开')
  const w = writeOutingSettings(e.db, { enabled: true, forum: '读书' })
  assert(w.ok && w.enabled && w.forum === '读书', '写入')
  e.cleanup()
  return '默认关闭'
})

await check('OUT-4', '记录帖子 → 生成草稿 → 审核通过', async () => {
  const e = env()
  const rec = recordItem(e.db, { forum: '读书', item: { tid: '123', title: '下雨天', url: 'https://x/1', author: '甲', excerpt: '看书' } })
  assert(rec.ok, '记录')
  eq(listItems(e.db).length, 1, '列表')
  const d = createDraft(e.db, { item: listItems(e.db)[0], reply: '我也喜欢下雨天看书。' })
  assert(d.ok, '草稿')
  const pending = listDrafts(e.db)
  eq(pending.length, 1, '待审')
  eq(pending[0].status, 'pending', '状态')
  const dec = decideDraft(e.db, { id: d.id, status: 'approved' })
  assert(dec.ok, '通过')
  eq(listDrafts(e.db, { status: 'pending' }).length, 0, '清空待审')
  eq(listDrafts(e.db, { status: 'approved' }).length, 1, '已通过')
  e.cleanup()
  return '审核闭环'
})

await check('OUT-5', '空回复拒绝；重复审核拒绝', async () => {
  const e = env()
  eq(createDraft(e.db, { reply: '  ' }).reason, 'empty_reply', '空回复')
  const d = createDraft(e.db, { reply: '嗯。' })
  decideDraft(e.db, { id: d.id, status: 'approved' })
  eq(decideDraft(e.db, { id: d.id, status: 'rejected' }).reason, 'not_found_or_decided', '已审过')
  e.cleanup()
  return '防重复'
})

await check('OUT-6', '读帖子正文（注入 fetch，带 Cookie 头）', async () => {
  let seen = null
  const fake = async (url, opts) => { seen = opts; return { ok: true, text: async () => THREAD_HTML } }
  const r = await fetchThread('123456', { fetchImpl: fake, cookie: 'BDUSS=abc' })
  assert(r.ok && r.body.includes('看书'), '正文')
  assert(seen.headers.cookie === 'BDUSS=abc', 'Cookie 头')
  return '正文读取'
})

await check('REPLY-1', '解析回复：作者、正文、语气', async () => {
  const html = '<div data-field="{&quot;content&quot;:{&quot;post_id&quot;:&quot;1&quot;,&quot;content&quot;:&quot;写得真好，支持&quot;},&quot;author&quot;:{&quot;user_name&quot;:&quot;阿蓝&quot;}}"></div>' +
    '<div data-field="{&quot;content&quot;:{&quot;post_id&quot;:&quot;2&quot;,&quot;content&quot;:&quot;闭嘴吧，垃圾&quot;},&quot;author&quot;:{&quot;user_name&quot;:&quot;路人&quot;}}"></div>'
  const list = parseThreadReplies(html)
  eq(list.length, 2, '两条')
  eq(list[0].author, '阿蓝', '作者')
  eq(list[0].tone, 'friendly', '友好')
  eq(list[1].tone, 'aggressive', '挑衅')
  return '解析'
})

await check('REPLY-2', '回复抓取：注入 fetch，带 Cookie', async () => {
  const html = '<div class="d_post_content">普通回复</div>'
  let seen = null
  const r = await fetchThreadReplies('123', { fetchImpl: async (url, opts) => { seen = opts; return { ok: true, text: async () => html } }, cookie: 'BDUSS=x' })
  assert(r.ok && r.replies.length === 1, '抓到：' + JSON.stringify(r))
  eq(seen.headers.cookie, 'BDUSS=x', 'Cookie')
  eq(classifyReplyTone('普通的一句话'), 'neutral', '中性')
  return '抓取'
})

await check('PLAT-1', '豆瓣小组只读解析', async () => {
  const html = '<a href="https://www.douban.com/group/topic/123/">第一个话题</a><a href="https://www.douban.com/group/topic/123/">重复</a><a href="https://www.douban.com/group/topic/456/">第二个</a>'
  const list = parseGroupTopics(html)
  eq(list.length, 2, '两条')
  eq(list[0].tid, '123', 'tid')
  let seen = null
  const r = await fetchGroup('g1', { fetchImpl: async (u) => { seen = u; return { ok: true, text: async () => html } } })
  assert(r.ok && r.items.length === 2, '抓取')
  assert(seen.includes('/group/g1/discussion'), 'URL')
  return '豆瓣'
})

await check('OUTING-10', '新版贴吧列表：绝对 /p/ 链接可解析', async () => {
  const html = '<a href="https://tieba.baidu.com/p/123456?fr=frs"><div class="thread-title">新版标题</div></a>'
  const items = parseForum(html)
  assert(items.length === 1 && items[0].tid === '123456' && items[0].title.includes('新版标题'), '解析：' + JSON.stringify(items))
  return '新版列表'
})


const failed = rows.filter((r) => r.status === 'fail')
console.log('# 贴吧外出（OUT）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
