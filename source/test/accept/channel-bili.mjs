#!/usr/bin/env node
/** v42 B站只读 adapter：视频简介/正文 + 评论深读；fixture，不联网。 */
import {
  createBiliAdapter,
  normalizeBiliVideo,
  normalizeBiliComments,
  stripBiliText,
  bvidFromInput,
} from '../../lib/channels/bili.js'
import { ChannelRegistry } from '../../lib/channels/registry.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const FIXED_NOW = Date.parse('2026-11-30T12:00:00+08:00')
const BVID = 'BV1xx411c7mD'
const URL_BILI = 'https://www.bilibili.com/video/' + BVID

const viewPayload = () => ({
  code: 0,
  data: {
    bvid: BVID,
    aid: 170001,
    title: '标题',
    desc: '简介正文\n第二行',
    desc_v2: [{ raw_text: '简介正文', type: 1, biz_id: 0 }],
    pubdate: 1700000000,
    ctime: 1700000001,
    duration: 123,
    tname: '生活',
    pic: 'https://i0.hdslb.com/bfs/archive/x.jpg',
    owner: { mid: 42, name: 'UP主' },
    stat: { view: 1000, danmaku: 10, reply: 3, favorite: 4, coin: 5, share: 6, like: 7 },
    tags: [{ tag_name: '测试', tag_id: 1 }],
  },
})

const replyPayload = () => ({
  code: 0,
  data: {
    page: { count: 3 },
    replies: [
      {
        rpid: 1001,
        member: { mid: 7, uname: '甲' },
        content: { message: '第一条<b>热评</b>' },
        like: 9,
        ctime: 1700000100,
        replies: [{ rpid: 1002, member: { mid: 8, uname: '乙' }, content: { message: '嵌套回复' }, like: 1, ctime: 1700000200 }],
      },
      { rpid: 1003, member: { mid: 9, uname: '丙' }, content: { message: '第二条' }, like: 2, ctime: 1700000300 },
    ],
  },
})

function makeFetch({ viewResponse = null, replyResponse = null, throwOn = null } = {}) {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    calls.push({ url: u, headers: init.headers ?? {}, hasSignal: Boolean(init.signal) })
    if (throwOn && u.includes(throwOn)) throw new Error('socket down')
    if (u.includes('/x/web-interface/view')) {
      return viewResponse ?? { ok: true, status: 200, json: async () => viewPayload() }
    }
    if (u.includes('/x/v2/reply')) {
      return replyResponse ?? { ok: true, status: 200, json: async () => replyPayload() }
    }
    throw new Error('unexpected_request:' + u)
  }
  return { calls, fetchImpl }
}

const adapter = (fetchImpl) => createBiliAdapter({ fetchImpl, now: () => FIXED_NOW })

await check('BILI-1 评论深读：稳定结构、作者、嵌套、limit', async () => {
  const { calls, fetchImpl } = makeFetch()
  const r = await adapter(fetchImpl).read({ kind: 'comments', url: URL_BILI, limit: 5 })
  assert(r.ok && r.kind === 'comments' && r.bvid === BVID, JSON.stringify(r))
  assert(r.count === 2 && r.items.length === 2, JSON.stringify({ count: r.count, items: r.items }))
  assert(r.items[0] === '第一条热评' && r.items[1] === '第二条', JSON.stringify(r.items))
  assert(r.comments.total === 3, 'total=' + r.comments.total)
  assert(r.comments.items[0].author.name === '甲' && r.comments.items[0].like === 9, JSON.stringify(r.comments.items[0]))
  assert(r.comments.items[0].replies.length === 1 && r.comments.items[0].replies[0].text === '嵌套回复', JSON.stringify(r.comments.items[0].replies))
  assert(r.text.includes('第一条热评') && r.text.includes('嵌套回复'), JSON.stringify(r.text))
  assert(r.fetchedAt === '2026-11-30T04:00:00.000Z', r.fetchedAt)
  assert(r.readOnly === true && r.source === 'bilibili', 'source/readonly')
  assert(calls.length === 2 && calls[0].url.includes('bvid=' + BVID) && calls[1].url.includes('ps=5'), JSON.stringify(calls.map((x) => x.url)))
})

await check('BILI-2 视频信息/简介正文，不请求评论', async () => {
  const { calls, fetchImpl } = makeFetch()
  const r = await adapter(fetchImpl).read({ kind: 'video', bvid: BVID })
  assert(r.ok && r.kind === 'video' && r.video, JSON.stringify(r))
  assert(r.video.title === '标题' && r.video.descText === '简介正文\n第二行', JSON.stringify(r.video))
  assert(r.video.descV2[0].text === '简介正文' && r.video.descV2[0].bizId === '0', JSON.stringify(r.video.descV2))
  assert(r.video.owner.name === 'UP主' && r.video.stats.like === 7 && r.video.stats.reply === 3, JSON.stringify(r.video))
  assert(r.video.tags[0] === '测试' && r.video.tname === '生活', JSON.stringify(r.video))
  assert(r.text.includes('标题') && r.text.includes('简介正文') && r.comments === null && r.count === 0, JSON.stringify(r.text))
  assert(calls.length === 1 && calls[0].url.includes('/view'), JSON.stringify(calls.map((x) => x.url)))
})

await check('BILI-3 detail 一次 view + 评论，正文与评论合并', async () => {
  const { calls, fetchImpl } = makeFetch()
  const r = await adapter(fetchImpl).read({ kind: 'detail', url: URL_BILI, limit: 10, maxNested: 1 })
  assert(r.ok && r.video && r.comments, JSON.stringify(r))
  assert(r.comments.items[0].text === '第一条热评' && r.comments.items[0].replies.length === 1, JSON.stringify(r.comments.items[0]))
  assert(r.text.includes('标题') && r.text.includes('简介正文') && r.text.includes('第二条'), JSON.stringify(r.text))
  assert(calls.filter((x) => x.url.includes('/view')).length === 1, 'view count')
  assert(calls.some((x) => x.url.includes('ps=10')), JSON.stringify(calls.map((x) => x.url)))
})

await check('BILI-4 裸 BV / av / 短链 / 无 bvid', async () => {
  const { calls, fetchImpl } = makeFetch()
  const a = adapter(fetchImpl)
  assert(bvidFromInput(BVID) === BVID && bvidFromInput(URL_BILI) === BVID, 'bvidFromInput')
  assert((await a.read({ kind: 'video', url: BVID })).ok, 'bare bvid')
  const av = await a.read({ kind: 'video', url: 'https://www.bilibili.com/video/av170001' })
  assert(!av.ok && av.reason === 'av_unsupported', JSON.stringify(av))
  const short = await a.read({ kind: 'video', url: 'https://b23.tv/abcd' })
  assert(!short.ok && short.reason === 'short_link_unsupported', JSON.stringify(short))
  const none = await a.read({ kind: 'video', url: 'https://example.com/x' })
  assert(!none.ok && none.reason === 'no_bvid' && none.items.length === 0, JSON.stringify(none))
  assert((await a.read({ kind: 'unknown', url: URL_BILI })).reason === 'unsupported_kind', 'kind')
  assert(calls.length === 1, 'only bare bvid fetched: ' + calls.length)
})

await check('BILI-5 风控/登录墙只报错，不绕过（无 Cookie/Authorization）', async () => {
  const risk = makeFetch({ viewResponse: { ok: true, status: 200, json: async () => ({ code: -352, message: 'risk' }) } })
  const r = await adapter(risk.fetchImpl).read({ kind: 'detail', url: URL_BILI })
  assert(!r.ok && r.reason === 'view_api_risk_control', JSON.stringify(r))
  assert(r.video === null && r.comments === null && Array.isArray(r.items), JSON.stringify(r))
  assert(risk.calls.length === 1, 'stopped after view')
  const headerNames = Object.keys(risk.calls[0].headers).map((x) => x.toLowerCase())
  assert(!headerNames.some((x) => x === 'cookie' || x === 'authorization'), JSON.stringify(headerNames))

  const deny = makeFetch({ replyResponse: { ok: true, status: 200, json: async () => ({ code: -403 }) } })
  const d = await adapter(deny.fetchImpl).read({ kind: 'detail', url: URL_BILI })
  assert(!d.ok && d.reason === 'reply_api_access_denied', JSON.stringify(d))
  assert(d.video && d.video.bvid === BVID, 'partial video kept for diagnosis')
  assert(d.comments === null, 'no fake comments')
})

await check('BILI-6 HTTP/网络/超时错误码', async () => {
  const limited = makeFetch({ viewResponse: { ok: false, status: 412 } })
  assert((await adapter(limited.fetchImpl).read({ kind: 'video', url: URL_BILI })).reason === 'view_rate_limited', '412')
  const down = makeFetch({ viewResponse: { ok: false, status: 500 } })
  assert((await adapter(down.fetchImpl).read({ kind: 'video', url: URL_BILI })).reason === 'view_http_500', '500')
  const broken = makeFetch({ throwOn: '/view' })
  const br = await adapter(broken.fetchImpl).read({ kind: 'video', url: URL_BILI })
  assert(br.reason === 'fetch_failed' && Boolean(br.detail), JSON.stringify(br))
  const timeoutAdapter = createBiliAdapter({
    fetchImpl: async () => { const error = new Error('timed out'); error.name = 'TimeoutError'; throw error },
    now: () => FIXED_NOW,
  })
  assert((await timeoutAdapter.read({ kind: 'video', url: URL_BILI })).reason === 'fetch_timeout', 'timeout')
  const replyDown = makeFetch({ replyResponse: { ok: false, status: 503 } })
  const rd = await adapter(replyDown.fetchImpl).read({ kind: 'comments', url: URL_BILI })
  assert(rd.reason === 'reply_http_503', JSON.stringify(rd))
  const noAid = makeFetch({ viewResponse: { ok: true, status: 200, json: async () => ({ code: 0, data: { bvid: BVID } }) } })
  assert((await adapter(noAid.fetchImpl).read({ kind: 'detail', url: URL_BILI })).reason === 'no_aid', 'no aid')
})

await check('BILI-7 registry read + send 明确拒绝', async () => {
  const { fetchImpl } = makeFetch()
  const reg = new ChannelRegistry()
  const a = adapter(fetchImpl)
  reg.register(a)
  const r = await reg.read('bili', { kind: 'video', url: URL_BILI })
  assert(r.ok && r.result.video.title === '标题', JSON.stringify(r))
  const s = await reg.send('bili', { text: 'x' })
  assert(!s.ok && s.error === 'send_not_supported', JSON.stringify(s))
  assert(a.capabilities.read && !a.capabilities.send && a.health().loginBypass === false, JSON.stringify(a.health()))
})

await check('BILI-8 normalize 纯函数 / HTML 清理 / 空评论', async () => {
  const v = normalizeBiliVideo(viewPayload())
  assert(v && v.bvid === BVID && v.stats.view === 1000, JSON.stringify(v))
  const c = normalizeBiliComments(replyPayload(), { limit: 1, maxNested: 0 })
  assert(c.count === 1 && c.items[0].replies.length === 0 && c.text === '第一条热评', JSON.stringify(c))
  assert(stripBiliText('<b>a</b><br>b &amp; c') === 'a\nb & c', JSON.stringify(stripBiliText('<b>a</b><br>b &amp; c')))
  assert(stripBiliText('x &#99999999; y') === 'x &#99999999; y', 'bad entity')
  const empty = makeFetch({ replyResponse: { ok: true, status: 200, json: async () => ({ code: 0, data: { page: { count: 0 }, replies: null } }) } })
  const er = await adapter(empty.fetchImpl).read({ kind: 'comments', url: URL_BILI })
  assert(er.ok && er.count === 0 && er.items.length === 0 && er.text === '', JSON.stringify(er))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
