/**
 * v42 B 站只读 adapter：视频信息/简介正文 + 评论深读。
 *
 * 边界：
 * - 只读，不提供 send；
 * - 只用公开 web API，不带 Cookie、不登录、不绕验证码/风控；
 * - 所有网络调用都从 `fetchImpl` 注入，测试用 fixture，不访问外网；
 * - 返回结构固定：`{ ok, kind, bvid, source, readOnly, fetchedAt, video, comments, text, count, items }`。
 */
import { bvidOf } from '../learn/bili.js'

const UA = 'Mozilla/5.0 Chrome/124'
const HEADERS = Object.freeze({
  'user-agent': UA,
  referer: 'https://www.bilibili.com/',
  accept: 'application/json, text/plain, */*',
})

const VIEW_API = 'https://api.bilibili.com/x/web-interface/view?bvid='
const REPLY_API = 'https://api.bilibili.com/x/v2/reply?type=1&sort=2&ps='

const MAX_COMMENTS = 20
const MAX_NESTED = 3
const MAX_DESC_CHARS = 4000
const MAX_COMMENT_CHARS = 1000

const KINDS = Object.freeze({
  comments: 'comments',
  reply: 'comments',
  replies: 'comments',
  video: 'video',
  content: 'video',
  body: 'video',
  desc: 'video',
  detail: 'detail',
  all: 'detail',
  both: 'detail',
})

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(n)))
}

function iso(ms) {
  return new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()
}

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function decodeEntities(text = '') {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    const key = String(code).toLowerCase()
    if (key === 'nbsp') return ' '
    if (key === 'amp') return '&'
    if (key === 'lt') return '<'
    if (key === 'gt') return '>'
    if (key === 'quot') return '"'
    if (key === '#39' || key === 'apos') return "'"
    if (key.startsWith('#x')) {
      const point = Number.parseInt(key.slice(2), 16)
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match
    }
    if (key.startsWith('#')) {
      const point = Number.parseInt(key.slice(1), 10)
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match
    }
    return match
  })
}

/**
 * 清理 B 站文本：`<br>` 保留为换行，其余标签去掉，实体解码。
 * @param {unknown} input
 * @param {{maxChars?:number, oneLine?:boolean}} opts
 */
export function stripBiliText(input, { maxChars = MAX_DESC_CHARS, oneLine = false } = {}) {
  let text = String(input ?? '')
  text = text.replace(/<br\s*\/?>/gi, oneLine ? ' ' : '\n')
  text = text.replace(/<[^>]*>/g, '')
  text = decodeEntities(text)
  text = text.replace(/\r\n?/g, '\n')
  if (oneLine) text = text.replace(/\s+/g, ' ')
  else {
    text = text.replace(/[ \t]+\n/g, '\n')
    text = text.replace(/\n{3,}/g, '\n\n')
  }
  text = text.trim()
  const max = Math.max(0, Number(maxChars) || 0)
  return max > 0 ? text.slice(0, max) : text
}

/** 支持完整 URL、裸 BV 号；不解析 av 号或 b23 短链（避免额外网络/登录态）。 */
export function bvidFromInput(input) {
  const raw = String(input ?? '').trim()
  if (!raw) return ''
  const direct = raw.match(/^(BV[0-9A-Za-z]+)$/)
  if (direct) return direct[1]
  return bvidOf(raw)
}

function apiData(payload) {
  if (!payload || typeof payload !== 'object') return null
  if (payload.data && typeof payload.data === 'object') return payload.data
  return payload
}

function normalizeDescV2(list) {
  if (!Array.isArray(list)) return []
  return list
    .slice(0, 20)
    .map((item) => ({
      text: stripBiliText(item?.raw_text ?? item?.text ?? '', { maxChars: 1000 }),
      type: num(item?.type),
      bizId: String(item?.biz_id ?? ''),
    }))
    .filter((item) => item.text)
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return []
  return [...new Set(tags.map((tag) => String(tag?.tag_name ?? tag?.name ?? tag ?? '').trim()).filter(Boolean))].slice(0, 20)
}

function normalizeStats(stat) {
  const src = stat && typeof stat === 'object' ? stat : {}
  return {
    view: num(src.view),
    danmaku: num(src.danmaku),
    reply: num(src.reply),
    favorite: num(src.favorite),
    coin: num(src.coin),
    share: num(src.share),
    like: num(src.like),
  }
}

/**
 * 把 `x/web-interface/view` 的响应（整包或 `data`）归一成稳定视频结构。
 * @param {unknown} payload
 * @param {{bvid?:string}} opts
 * @returns {null|object}
 */
export function normalizeBiliVideo(payload, { bvid = '' } = {}) {
  const data = apiData(payload)
  if (!data || typeof data !== 'object') return null
  const id = String(data.bvid ?? bvid ?? '').trim()
  if (!id) return null
  const descRaw = String(data.desc ?? '')
  const descText = stripBiliText(descRaw, { maxChars: MAX_DESC_CHARS })
  return {
    bvid: id,
    aid: num(data.aid),
    title: stripBiliText(data.title ?? '', { maxChars: 300, oneLine: true }),
    desc: descRaw.slice(0, MAX_DESC_CHARS),
    descText,
    descV2: normalizeDescV2(data.desc_v2),
    owner: {
      mid: String(data.owner?.mid ?? ''),
      name: stripBiliText(data.owner?.name ?? '', { maxChars: 80, oneLine: true }),
    },
    stats: normalizeStats(data.stat),
    pubdate: num(data.pubdate),
    ctime: num(data.ctime),
    duration: num(data.duration),
    tname: stripBiliText(data.tname ?? '', { maxChars: 40, oneLine: true }),
    pic: String(data.pic ?? ''),
    tags: normalizeTags(data.tags),
  }
}

/**
 * 归一单条评论；`maxNested` 控制每条评论保留的子回复条数（默认 0）。
 * @param {unknown} raw
 * @param {{maxNested?:number}} opts
 */
export function normalizeBiliComment(raw, { maxNested = 0 } = {}) {
  if (!raw || typeof raw !== 'object') return null
  const nestedLimit = clampInt(maxNested, 0, MAX_NESTED, 0)
  const nested = Array.isArray(raw.replies) && nestedLimit > 0
    ? raw.replies.slice(0, nestedLimit).map((item) => normalizeBiliComment(item, { maxNested: 0 })).filter(Boolean)
    : []
  return {
    id: String(raw.rpid_str ?? raw.rpid ?? ''),
    rootId: String(raw.root_str ?? raw.root ?? ''),
    parentId: String(raw.parent_str ?? raw.parent ?? ''),
    author: {
      mid: String(raw.member?.mid ?? ''),
      name: stripBiliText(raw.member?.uname ?? '', { maxChars: 80, oneLine: true }),
    },
    text: stripBiliText(raw.content?.message ?? '', { maxChars: MAX_COMMENT_CHARS, oneLine: true }),
    like: num(raw.like),
    ctime: num(raw.ctime),
    replyCount: num(raw.rcount ?? raw.count ?? nested.length),
    replies: nested,
  }
}

function flattenCommentText(comment) {
  const own = String(comment?.text ?? '').trim()
  const children = Array.isArray(comment?.replies) ? comment.replies.map((x) => String(x?.text ?? '').trim()).filter(Boolean) : []
  return [own, ...children].filter(Boolean).join('\n')
}

/**
 * 把 `x/v2/reply` 的响应（整包或 `data`）归一成稳定评论结构。
 * `items` 只含顶层评论；嵌套回复在 `items[].replies`，`text` 含顶层 + 嵌套。
 * @param {unknown} payload
 * @param {{limit?:number, maxNested?:number}} opts
 */
export function normalizeBiliComments(payload, { limit = 8, maxNested = MAX_NESTED } = {}) {
  const data = apiData(payload)
  if (!data || typeof data !== 'object') return null
  const top = Array.isArray(data.replies) ? data.replies : []
  const capped = top.slice(0, clampInt(limit, 1, MAX_COMMENTS, 8))
  const items = capped
    .map((item) => normalizeBiliComment(item, { maxNested }))
    .filter((item) => item && (item.text || item.replies.length))
  const text = items.map(flattenCommentText).filter(Boolean).join('\n')
  const total = num(data.page?.count ?? data.cursor?.all_count ?? top.length)
  return {
    total: total || items.length,
    count: items.length,
    items,
    text,
  }
}

function reasonOfApi(code) {
  const n = Number(code)
  if (n === -352) return 'risk_control'
  if (n === -401 || n === -403) return 'access_denied'
  if (n === -404) return 'not_found'
  if (n === -412 || n === -509) return 'rate_limited'
  if (n === -400) return 'bad_request'
  return 'error_' + (Number.isFinite(n) ? n : 'unknown')
}

function reasonOfHttp(status) {
  const n = Number(status)
  if (n === 403) return 'access_denied'
  if (n === 404) return 'not_found'
  if (n === 412 || n === 429) return 'rate_limited'
  return 'http_' + (Number.isFinite(n) && n > 0 ? n : 0)
}

function isTimeout(error) {
  const name = String(error?.name ?? '')
  const message = String(error?.message ?? '')
  return name === 'TimeoutError' || name === 'AbortError' || /timeout|aborted/i.test(message)
}

function baseResult({ kind = '', bvid = '', now }) {
  return {
    ok: false,
    kind,
    bvid,
    source: 'bilibili',
    readOnly: true,
    fetchedAt: iso(now),
    video: null,
    comments: null,
    text: '',
    count: 0,
    items: [],
  }
}

function failed(base, reason, extra = {}) {
  return { ...base, ok: false, reason, ...extra }
}

async function requestJson({ fetchImpl, url, step, timeoutMs }) {
  if (typeof fetchImpl !== 'function') return { ok: false, reason: 'fetch_not_available' }
  let response
  try {
    const init = { headers: HEADERS }
    if (Number(timeoutMs) > 0 && typeof globalThis.AbortSignal?.timeout === 'function') init.signal = globalThis.AbortSignal.timeout(Number(timeoutMs))
    response = await fetchImpl(url, init)
  } catch (error) {
    return { ok: false, reason: isTimeout(error) ? 'fetch_timeout' : 'fetch_failed', detail: String(error?.message ?? error) }
  }
  if (!response || typeof response !== 'object') return { ok: false, reason: 'fetch_failed', detail: 'bad_response' }
  if (response.ok === false) return { ok: false, reason: step + '_' + reasonOfHttp(response.status) }
  let payload
  try {
    payload = await response.json()
  } catch {
    return { ok: false, reason: step + '_bad_json' }
  }
  const code = Number(payload?.code ?? 0)
  if (Number.isFinite(code) && code !== 0) {
    return { ok: false, reason: step + '_api_' + reasonOfApi(code), apiCode: code }
  }
  return { ok: true, payload }
}

/** 兼容旧写法：只要评论正文时返回 `{ok,bvid,count,text,items}`。 */
function commentsOnlyResult(base, comments) {
  return {
    ...base,
    ok: true,
    video: null,
    comments,
    text: comments.text,
    count: comments.items.length,
    items: comments.items.map((x) => x.text).filter(Boolean),
  }
}

function buildVideoText(video) {
  return [video.title, video.descText].filter(Boolean).join('\n\n')
}

function buildDetailText(video, comments) {
  return [video.title, video.descText, comments.text].filter(Boolean).join('\n\n')
}

/**
 * @param {{
 *   fetchImpl?:Function,
 *   timeoutMs?:number,
 *   maxNested?:number,
 *   now?:() => number,
 * }} opts
 */
export function createBiliAdapter({ fetchImpl = globalThis.fetch, timeoutMs = 12000, maxNested = MAX_NESTED, now = () => Date.now() } = {}) {
  const adapterMaxNested = clampInt(maxNested, 0, MAX_NESTED, MAX_NESTED)

  const loadView = async (bvid) => requestJson({ fetchImpl, url: VIEW_API + encodeURIComponent(bvid), step: 'view', timeoutMs })
  const loadComments = async (aid, limit) => requestJson({ fetchImpl, url: REPLY_API + clampInt(limit, 1, MAX_COMMENTS, 8) + '&oid=' + encodeURIComponent(String(aid)), step: 'reply', timeoutMs })

  return {
    id: 'bili',
    name: 'B站',
    capabilities: { read: true, send: false },
    health() {
      return {
        ok: true,
        id: 'bili',
        name: 'B站',
        mode: 'read_only',
        capabilities: { read: true, send: false },
        loginBypass: false,
        network: typeof fetchImpl === 'function' ? 'fetch_injected_or_global' : 'unavailable',
      }
    },
    normalize: normalizeBiliVideo,
    normalizeVideo: normalizeBiliVideo,
    normalizeComments: normalizeBiliComments,

    /**
     * @param {{
     *   kind?:'comments'|'video'|'detail',
     *   url?:string,
     *   bvid?:string,
     *   limit?:number,
     *   maxNested?:number,
     * }} req
     */
    async read({ kind = 'comments', url = '', bvid = '', limit = 8, maxNested: nestedArg } = {}) {
      const wanted = KINDS[String(kind ?? '').toLowerCase()]
      const base = baseResult({ kind: wanted ?? String(kind ?? ''), bvid: '', now: now() })
      if (!wanted) return failed(base, 'unsupported_kind')
      const input = String(url ?? '').trim() || String(bvid ?? '').trim()
      const id = bvidFromInput(input)
      if (!id) {
        if (/^https?:\/\/b23\.tv\//i.test(input)) return failed(base, 'short_link_unsupported')
        if (/\/video\/av\d+/i.test(input)) return failed(base, 'av_unsupported')
        return failed(base, 'no_bvid')
      }
      const resultBase = { ...base, kind: wanted, bvid: id }
      const topLimit = clampInt(limit, 1, MAX_COMMENTS, 8)
      const nestedLimit = clampInt(nestedArg ?? adapterMaxNested, 0, MAX_NESTED, adapterMaxNested)

      const view = await loadView(id)
      if (!view.ok) return failed(resultBase, view.reason, { detail: view.detail, apiCode: view.apiCode })
      const video = normalizeBiliVideo(view.payload, { bvid: id })
      if (!video) return failed(resultBase, 'view_bad_payload')

      if (wanted === 'video') {
        return {
          ...resultBase,
          ok: true,
          video,
          comments: null,
          text: buildVideoText(video),
          count: 0,
          items: [],
        }
      }

      const aid = Number(video.aid)
      if (!Number.isFinite(aid) || aid <= 0) {
        return failed(resultBase, 'no_aid', wanted === 'detail' ? { video } : {})
      }
      const reply = await loadComments(aid, topLimit)
      if (!reply.ok) return failed(resultBase, reply.reason, { detail: reply.detail, apiCode: reply.apiCode, ...(wanted === 'detail' ? { video } : {}) })
      const comments = normalizeBiliComments(reply.payload, { limit: topLimit, maxNested: nestedLimit })
      if (!comments) return failed(resultBase, 'reply_bad_payload', wanted === 'detail' ? { video } : {})

      if (wanted === 'comments') return commentsOnlyResult(resultBase, comments)
      return {
        ...resultBase,
        ok: true,
        video,
        comments,
        text: buildDetailText(video, comments),
        count: comments.items.length,
        items: comments.items.map((x) => x.text).filter(Boolean),
      }
    },
  }
}
