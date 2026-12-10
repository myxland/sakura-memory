#!/usr/bin/env node
/** 贴吧登录/我的帖子/发帖（TIE-AUTH）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fetchLoginStatus, parseMyThreads, fetchMyThreads, postReply, checkPostTone } from '../../lib/world/tieba-auth.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('TIE-LOGIN-1', '登录态：无 Cookie 直接说没登录；有 Cookie 解析 is_login', async () => {
  const none = await fetchLoginStatus({})
  eq(none.loggedIn, false, '无 Cookie')
  eq(none.reason, 'no_cookie', '原因')
  const fake = async () => ({ ok: true, text: async () => JSON.stringify({ is_login: 1, tbs: 'abc' }) })
  const r = await fetchLoginStatus({ cookie: 'BDUSS=x', fetchImpl: fake })
  assert(r.ok && r.loggedIn && r.tbs === 'abc', '登录：' + JSON.stringify(r))
  const bad = async () => ({ ok: true, text: async () => 'not json' })
  eq((await fetchLoginStatus({ cookie: 'BDUSS=x', fetchImpl: bad })).reason, 'bad_json', '坏 JSON')
  return '登录态'
})

await check('TIE-MSG-1', '我的帖子：解析标题/tid，去重', async () => {
  const html = '<a href="https://tieba.baidu.com/p/123">第一个帖子</a><a href="https://tieba.baidu.com/p/123">重复</a><a href="https://tieba.baidu.com/p/456">第二个</a>'
  const list = parseMyThreads(html)
  eq(list.length, 2, '两条')
  eq(list[0].tid, '123', 'tid')
  eq(list[0].title, '第一个帖子', '标题')
  let seen = null
  const fake = async (url) => { seen = url; return { ok: true, text: async () => html } }
  const r = await fetchMyThreads({ cookie: 'BDUSS=x', fetchImpl: fake })
  assert(r.ok && r.threads.length === 2, '抓取')
  assert(seen.includes('/i/i/my_tie'), 'URL')
  return '我的帖子'
})

await check('TIE-POST-1', '发帖：缺 Cookie/tbs 拒绝；提交带 kw/content/tbs', async () => {
  eq((await postReply({ forum: '大肥鱼', content: 'hi' })).reason, 'no_cookie', '缺 Cookie')
  eq((await postReply({ forum: '大肥鱼', content: 'hi', cookie: 'c' })).reason, 'no_tbs', '缺 tbs')
  let seen = null
  const fake = async (url, opts) => { seen = { url, opts }; return { ok: true, text: async () => JSON.stringify({ no: 0 }) } }
  const r = await postReply({ forum: '大肥鱼', tid: '9', content: 'hi', cookie: 'BDUSS=x', tbs: 't', fetchImpl: fake })
  assert(r.ok, '成功：' + JSON.stringify(r))
  assert(seen.url.includes('/f/commit/post/add'), 'URL')
  assert(String(seen.opts.body).includes('kw=%E5%A4%A7%E8%82%A5%E9%B1%BC'), 'kw 编码')
  assert(String(seen.opts.body).includes('tbs=t'), 'tbs')
  const reject = async () => ({ ok: true, text: async () => JSON.stringify({ no: 4, error: '验证码' }) })
  eq((await postReply({ forum: '大肥鱼', content: 'hi', cookie: 'c', tbs: 't', fetchImpl: reject })).reason, 'server_reject', '服务端拒绝')
  return '发帖协议'
})

await check('TIE-TPL-1', '发帖前检查：太长/挑衅/链接/隐私', async () => {
  assert(checkPostTone('').issues.includes('empty'), '空')
  assert(checkPostTone('垃圾').issues.includes('aggressive'), '挑衅')
  assert(checkPostTone('看这个 https://x.com').issues.includes('link'), '链接')
  assert(checkPostTone('我电话 13800138000').issues.includes('personal_info'), '隐私')
  assert(checkPostTone('今天天气不错，出去走了走').ok, '正常')
  return '检查'
})

await check('TIE-REPLY-1', '回复某层带 quote_id', async () => {
  let body = ''
  const fake = async (url, opts) => { body = String(opts.body); return { ok: true, text: async () => JSON.stringify({ no: 0 }) } }
  const r = await postReply({ forum: '大肥鱼', tid: '9', content: '回你', cookie: 'c', tbs: 't', replyTo: '77', fetchImpl: fake })
  assert(r.ok && body.includes('quote_id=77'), 'quote_id：' + body)
  return '楼中楼'
})

  await check('TIE-LOGIN-2', 'tbs 未登录时用 newmoindex 兜底', async () => {
    const fake = async (url) => {
      if (String(url).includes('/dc/common/tbs')) return { ok: true, text: async () => JSON.stringify({ is_login: 0, tbs: 'abc' }) }
      return { ok: true, text: async () => JSON.stringify({ data: { is_login: true } }) }
    }
    const r = await fetchLoginStatus({ cookie: 'BDUSS=x', fetchImpl: fake })
    assert(r.ok && r.loggedIn && r.reason === 'ok_newmoindex' && r.tbs === 'abc', '兜底：' + JSON.stringify(r))
    return 'newmoindex 兜底'
  })


const failed = rows.filter((r) => r.status === 'fail')
console.log('# 贴吧登录/消息/发帖（TIE-AUTH）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
