#!/usr/bin/env node
/** B 自主发现：按兴趣从吧列表挑帖子入队的纯函数验收。 */
import { tiebaForumUrl, pickDiscovered, discoverTieba, parseBilibiliRanking, parseBilibiliSearch, sourceWeight } from '../../lib/learn/discovery.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('B-1', '吧 URL 编码与兴趣匹配', async () => {
  assert(tiebaForumUrl('李毅吧').includes('%E6%9D%8E%E6%AF%85%E5%90%A7'), '编码')
  const items = [
    { tid: '1', title: '周末旧书店推荐清单', url: 'https://tieba.baidu.com/p/1', excerpt: '周末去书店' },
    { tid: '2', title: '游戏攻略分享', url: 'https://tieba.baidu.com/p/2', excerpt: '原神' },
  ]
  eq(pickDiscovered(items, { terms: ['书店'] }).length, 1, '匹配')
  eq(pickDiscovered(items, { terms: ['书店'] })[0].tid, '1', '目标')
  return '匹配'
})

await check('B-2', '去重、上限、无兴趣标签返回空', async () => {
  const items = [
    { tid: '1', title: '猫的日常分享', url: 'u1' },
    { tid: '1', title: '猫的日常分享', url: 'u1' },
    { tid: '2', title: '狗的日常分享', url: 'u2' },
  ]
  eq(pickDiscovered(items, { terms: ['猫', '狗'], limit: 5 }).length, 2, '去重')
  eq(pickDiscovered(items, { terms: ['不存在'] }).length, 0, '不匹配')
  return '去重'
})

await check('B-3', '抓取失败明确返回', async () => {
  const r = await discoverTieba({ forum: 'x', fetchForum: async () => ({ ok: false, reason: 'http_403' }) })
  assert(r.ok === false && r.reason === 'http_403', '失败')
  return '失败'
})

await check('B-4', '过滤置顶/公告/纯数字标题', async () => {
  const items = [
    { tid: '1', title: '置顶【公告】吧规', url: 'u1' },
    { tid: '2', title: '259', url: 'u2' },
    { tid: '3', title: '今天去旧书店买了两本书', url: 'u3' },
  ]
  const out = pickDiscovered(items, { terms: [], limit: 5 })
  eq(out.length, 1, '只留正常帖')
  eq(out[0].tid, '3', '目标')
  return '噪声过滤'
})

await check('B-5', 'B站排行解析与兴趣过滤', async () => {
  const json = { data: { list: [
    { bvid: 'BV1', title: '旧书店探店视频', aid: 1 },
    { bvid: 'BV2', title: '游戏攻略分享', aid: 2 },
  ] } }
  const all = parseBilibiliRanking(json, { terms: [], limit: 5 })
  eq(all.length, 2, '全量')
  const hit = parseBilibiliRanking(json, { terms: ['书店'], limit: 5 })
  eq(hit.length, 1, '兴趣')
  eq(hit[0].url, 'https://www.bilibili.com/video/BV1', 'url')
  return 'B站排行'
})

await check('B-6', 'B站搜索解析与去标签', async () => {
  const json = { data: { result: [
    { bvid: 'BV1', title: '<em class="keyword">猫</em>的日常' },
    { bvid: 'BV2', title: '狗的日常' },
  ] } }
  const out = parseBilibiliSearch(json, { limit: 5 })
  eq(out.length, 2, '条数')
  eq(out[0].title, '猫的日常', '去标签')
  return 'B站搜索'
})

await check('B-7', '来源权重：论坛高、网页低', async () => {
  assert(sourceWeight('tieba') > sourceWeight('web'), '论坛应高于网页')
  assert(sourceWeight('bilibili') < sourceWeight('tieba'), 'B站低于贴吧')
  return '权重'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 自主发现（B）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
