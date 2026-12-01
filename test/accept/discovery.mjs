#!/usr/bin/env node
/** B 自主发现：按兴趣从吧列表挑帖子入队的纯函数验收。 */
import {
  DEFAULT_DISCOVERY_SOURCES,
  DEFAULT_SOURCE_WEIGHTS,
  discoverFromSources,
  discoverTieba,
  normalizeSourceWeights,
  parseBilibiliRanking,
  parseBilibiliSearch,
  pickDiscovered,
  planDiscoverySources,
  resolveSourceWeight,
  sourceWeight,
  tiebaForumUrl,
} from '../../lib/learn/discovery.js'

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

await check('B-8', '可配置来源权重：归一化 / 夹紧 / 按 key 与 source 解析', async () => {
  const n = normalizeSourceWeights({ tieba: 1.4, 'bad key': 2, bilibili: 9, nga: -1 })
  eq(n.weights.tieba, 1.4, '正常值')
  eq(n.weights.bilibili, 2, '上限夹紧')
  eq(n.weights.nga, 0, '下限夹紧')
  eq(n.ignored.length, 1, '非法键')
  eq(normalizeSourceWeights([['zhihu', 0.3]]).weights.zhihu, 0.3, '数组形式')
  eq(resolveSourceWeight('tieba', { tieba: 1.9 }), 1.9, '配置优先')
  eq(resolveSourceWeight('tieba', {}), DEFAULT_SOURCE_WEIGHTS.tieba, '回退默认')
  eq(resolveSourceWeight('some-host.example', {}, { source: 'web' }), DEFAULT_SOURCE_WEIGHTS.web, '网页按 source 回退')
  eq(resolveSourceWeight('unknown', {}), 0.5, '未知 0.5')
  return '1.4 / 夹紧 / host 回退'
})

await check('B-9', '自动发现计划：默认 B站+贴吧，配置追加、去重、白名单收窄', async () => {
  eq(DEFAULT_DISCOVERY_SOURCES.join(','), 'bilibili,tieba', '默认两项')
  const plan = planDiscoverySources({ configured: ['nga', 'bilibili', 'myblog'], forum: '李毅吧' })
  eq(plan.map((x) => x.key).join(','), 'bilibili,tieba,nga,myblog', '默认在前、追加去重')
  eq(plan.find((x) => x.key === 'tieba').forum, '李毅吧', '贴吧带吧名')
  const limited = planDiscoverySources({ configured: ['nga'], allow: ['tieba'] })
  eq(limited.map((x) => x.key).join(','), 'tieba', '白名单只收窄已知来源键')
  const hostAllow = planDiscoverySources({ configured: ['nga'], allow: ['example.com'] })
  eq(hostAllow.map((x) => x.key).join(','), 'bilibili,tieba,nga', '主机名白名单不限制来源键')
  return plan.map((x) => x.key).join(',')
})

await check('B-10', '多来源发现：B站+贴吧+自定义 adapter 轮转合并、去重', async () => {
  const calls = []
  const adapters = { nga: async ({ terms }) => { calls.push('nga:' + terms.join('/')); return { ok: true, items: [{ url: 'https://bbs.nga.cn/read.php?tid=1', title: 'NGA 帖子' }] } } }
  const fetchImpl = async (url) => {
    if (String(url).includes('search/type')) return { ok: true, json: async () => ({ data: { result: [{ bvid: 'BV1', title: 'B站视频' }] } }) }
    return { ok: false, status: 404, json: async () => ({}) }
  }
  const fetchForum = async (kw) => ({ ok: true, items: [{ tid: 't1', title: '贴吧旧书店推荐帖', url: 'https://tieba.baidu.com/p/1' }, { tid: 't2', title: '', url: 'https://tieba.baidu.com/p/2' }] })
  const r = await discoverFromSources({
    sources: planDiscoverySources({ configured: ['nga'], forum: '李毅吧' }),
    terms: ['旧书店'],
    limit: 5,
    forum: '李毅吧',
    deps: { fetchImpl, fetchForum, adapters },
  })
  assert(r.ok, JSON.stringify(r))
  eq(r.items.length, 3, '三来源各一条：' + JSON.stringify(r.items))
  eq(r.items.map((x) => x.source).sort().join(','), 'bilibili,nga,tieba', '来源标注')
  eq(r.results.length, 3, '每个来源都有结果')
  assert(r.results.every((x) => x.ok), '全部成功')
  eq(calls[0], 'nga:旧书店', 'adapter 收到 terms')
  assert(r.planned.join(',') === 'bilibili,tieba,nga', '计划回显')
  return r.items.map((x) => x.source).join('+')
})

await check('B-11', '多来源发现：URL 模板来源 / 去重 / 失败原因不静默', async () => {
  const custom = {
    key: 'rssfeed',
    url: 'https://feed.example/api?q={term}',
    parse: (json) => ({ ok: true, items: (json.items ?? []).map((x) => ({ url: x.link, title: x.title })) }),
  }
  const fetchImpl = async (url) => {
    if (String(url).startsWith('https://feed.example/')) return { ok: true, json: async () => ({ items: [{ link: 'https://feed.example/post/1', title: 'RSS 帖子一' }, { link: 'https://example.com/dup', title: '重复' }] }) }
    if (String(url).includes('search/type')) return { ok: true, json: async () => ({ data: { result: [{ bvid: 'BV1', title: 'B站视频' }] } }) }
    return { ok: false, status: 503 }
  }
  const r = await discoverFromSources({ sources: [custom], terms: ['咖啡'], limit: 5, deps: { fetchImpl } })
  assert(r.ok && r.items.length === 2, 'URL 模板来源：' + JSON.stringify(r))
  eq(r.items[0].source, 'rssfeed', '自定义来源标注')

  const mixed = await discoverFromSources({
    sources: ['bilibili', { key: 'rssfeed', url: 'https://feed.example/api?q={term}', parse: () => [{ url: 'https://www.bilibili.com/video/BV1', title: '重复' }] }, 'broken'],
    terms: ['咖啡'],
    limit: 5,
    deps: { fetchImpl },
  })
  assert(mixed.items.length === 1, '跨来源按 URL 去重：' + JSON.stringify(mixed.items))
  assert(mixed.results.find((x) => x.source === 'broken')?.reason === 'no_adapter', '缺 adapter 明确报错')
  eq(mixed.results.find((x) => x.source === 'rssfeed')?.count, 1, '适配器计数是去重前的')
  return '模板来源 + 去重 + no_adapter'
})

await check('B-12', '多来源发现：贴吧无吧名 / 抓取异常都不抛错', async () => {
  const noForum = await discoverFromSources({ sources: ['tieba'], terms: [], deps: { fetchForum: async () => ({ ok: true, items: [] }) } })
  eq(noForum.ok, false, '无吧名不产出')
  eq(noForum.results[0].reason, 'no_forum', 'no_forum')
  const boom = await discoverFromSources({ sources: ['bilibili'], terms: ['x'], deps: { fetchImpl: async () => { throw new Error('net down') } } })
  eq(boom.items.length, 0, '异常无产出')
  eq(boom.results[0].reason, 'net down', '异常原因回传')
  return 'no_forum / 异常'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 自主发现（B）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
