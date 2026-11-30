/**
 * v42 B 站只读 adapter：视频信息/简介正文 + 评论深读 + 翻页。
 *
 * 边界：
 * - 只读，不提供 send；
 * - 只用公开 web API，不带 Cookie、不登录、不绕验证码/风控；
 * - 所有网络调用都从 `fetchImpl` 注入，测试用 fixture，不访问外网；
 * - 返回结构固定：`{ ok, reason, detail, apiCode, kind, bvid, source, readOnly,
 *   fetchedAt, video, comments, text, count, items, total, page, pagesFetched,
 *   hasMore, nextPage, nextCursor, deduped }`（成功/失败同一组键）。
 * - 评论翻页支持旧接口页码（`pn`）与新接口游标（`next` / `is_end`）。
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
/** 新式评论接口：游标翻页（`next` / `is_end`）；旧接口用 `pn` 页码翻页。 */
const REPLY_MAIN_API = 'https://api.bilibili.com/x/v2/reply/main?type=1&mode=3&ps='

const MAX_COMMENTS = 20
const MAX_NESTED = 3
/** 单次 read 最多翻多少页（防止一次调用无限拉取）。 */
export const MAX_COMMENT_PAGES = 10
/** 跨页合并后保留的顶层评论上限，防止翻页放大内存。 */
const MAX_TOTAL_COMMENTS = 200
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
  const pageRaw = data.page && typeof data.page === 'object' ? data.page : {}
  const cursorRaw = data.cursor && typeof data.cursor === 'object' ? data.cursor : {}
  const total = num(pageRaw.count ?? cursorRaw.all_count ?? top.length)
  return {
    total: total || items.length,
    count: items.length,
    items,
    text,
    /** 翻页元数据：旧接口给 page/num/size，新接口给 cursor.next/is_end。 */
    pagination: {
      page: num(pageRaw.num),
      size: num(pageRaw.size),
      total: total || items.length,
      nextCursor: cursorRaw.next === undefined || cursorRaw.next === null || cursorRaw.next === '' ? null : String(cursorRaw.next),
      isEnd: cursorRaw.is_end === undefined || cursorRaw.is_end === null ? null : Boolean(cursorRaw.is_end),
    },
  }
}

/**
 * 合并多页归一化评论，按评论 id 去重（顶层与嵌套回复共用同一个 seen 集合）。
 * 不发起网络请求；`limit` 是合并后顶层评论上限（默认 200）。
 * @param {Array<object>} pages `normalizeBiliComments` 的返回值数组
 * @param {{limit?:number}} opts
 */
export function mergeBiliCommentPages(pages, { limit = MAX_TOTAL_COMMENTS } = {}) {
  const list = Array.isArray(pages) ? pages : []
  const cap = clampInt(limit, 1, MAX_TOTAL_COMMENTS, MAX_TOTAL_COMMENTS)
  const seen = new Set()
  const items = []
  let deduped = 0
  let total = 0
  for (const page of list) {
    if (!page || typeof page !== 'object') continue
    total = Math.max(total, num(page.total ?? page.pagination?.total))
    for (const raw of Array.isArray(page.items) ? page.items : []) {
      if (!raw || typeof raw !== 'object') continue
      if (items.length >= cap) break
      const id = String(raw.id ?? '')
      if (id && seen.has(id)) {
        deduped += 1
        continue
      }
      const replies = []
      for (const reply of Array.isArray(raw.replies) ? raw.replies : []) {
        if (!reply || typeof reply !== 'object') continue
        const replyId = String(reply.id ?? '')
        if (replyId && seen.has(replyId)) {
          deduped += 1
          continue
        }
        if (replyId) seen.add(replyId)
        replies.push(reply)
      }
      if (id) seen.add(id)
      items.push({ ...raw, replies })
    }
  }
  const text = items.map(flattenCommentText).filter(Boolean).join('\n')
  return { total: total || items.length, count: items.length, items, text, deduped }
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

function baseResult({ kind = '', bvid = '', now, page = 1 } = {}) {
  return {
    ok: false,
    /** 成功时也为 null，保证成功/失败返回同一组键。 */
    reason: null,
    detail: null,
    apiCode: null,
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
    /** 评论总数（接口给的总量；未知时为已取条数）。 */
    total: 0,
    /** 本次 read 的起始页码（1 起；游标模式沿用传入 page 或 1）。 */
    page: clampInt(page, 1, 10000, 1),
    /** 本次 read 实际请求成功的页数。 */
    pagesFetched: 0,
    /** 是否还有下一页/下一个游标；下次调用传 page+1 或 nextCursor。 */
    hasMore: false,
    nextPage: null,
    nextCursor: null,
    /** 跨页合并时按评论 id 去掉的重复条数。 */
    deduped: 0,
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

/**
 * 翻页读取评论。`request` 负责发一页请求（传入 `{page}` 或 `{cursor}`）。
 * 页码模式以接口返回的 `page.count` 判断 `hasMore`；没有总数时用“本页是否满页”兜底。
 * 游标模式以 `cursor.is_end` 判断；没有 `is_end` 时用“空页 / 无 next”兜底。
 * 任一页失败即整体失败（不返回半截评论，避免调用方误以为已读全）。
 */
async function readCommentPages({ mode, size, maxNested, maxPages, startPage = 1, startCursor = '', request }) {
  const pages = []
  let pagesFetched = 0
  let pageNo = clampInt(startPage, 1, 10000, 1)
  let cursor = String(startCursor ?? '')
  let hasMore = false
  let nextPage = null
  let nextCursor = null
  for (let i = 0; i < maxPages; i += 1) {
    const req = await request({ page: pageNo, cursor })
    if (!req.ok) return { ok: false, reason: req.reason, detail: req.detail, apiCode: req.apiCode, pagesFetched }
    const normalized = normalizeBiliComments(req.payload, { limit: size, maxNested })
    if (!normalized) return { ok: false, reason: 'reply_bad_payload', pagesFetched }
    pages.push(normalized)
    pagesFetched += 1
    const meta = normalized.pagination ?? {}
    const returned = normalized.items.length
    if (mode === 'cursor') {
      const next = meta.nextCursor ?? null
      const isEnd = meta.isEnd === null || meta.isEnd === undefined
        ? (returned === 0 || !next || next === cursor)
        : Boolean(meta.isEnd)
      nextCursor = next
      nextPage = null
      hasMore = !isEnd && Boolean(next)
      if (!hasMore) break
      cursor = next
    } else {
      const pageNum = Number(meta.page) > 0 ? Number(meta.page) : pageNo
      const pageSize = Number(meta.size) > 0 ? Number(meta.size) : size
      const total = num(meta.total)
      const consumed = pageNum * pageSize
      nextCursor = null
      nextPage = pageNo + 1
      hasMore = total > 0 ? consumed < total : returned >= size
      if (returned === 0) {
        hasMore = false
        break
      }
      if (!hasMore) break
      pageNo += 1
    }
  }
  const comments = mergeBiliCommentPages(pages, { limit: Math.max(size, size * maxPages) })
  return {
    ok: true,
    comments,
    pagesFetched,
    hasMore,
    nextPage: mode === 'page' && hasMore ? nextPage : null,
    nextCursor: mode === 'cursor' && hasMore ? nextCursor : null,
  }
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
  const loadCommentPage = async (aid, size, page) => requestJson({
    fetchImpl,
    url: REPLY_API + clampInt(size, 1, MAX_COMMENTS, 8) + '&pn=' + clampInt(page, 1, 10000, 1) + '&oid=' + encodeURIComponent(String(aid)),
    step: 'reply',
    timeoutMs,
  })
  const loadCommentCursor = async (aid, size, cursor) => {
    let url = REPLY_MAIN_API + clampInt(size, 1, MAX_COMMENTS, 8) + '&oid=' + encodeURIComponent(String(aid))
    if (String(cursor ?? '')) url += '&next=' + encodeURIComponent(String(cursor))
    return requestJson({ fetchImpl, url, step: 'reply', timeoutMs })
  }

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
     *   pageSize?:number,
     *   maxNested?:number,
     *   page?:number,
     *   cursor?:string|number,
     *   pages?:number,
     *   maxPages?:number,
     *   pagination?:'auto'|'page'|'cursor',
     * }} req
     */
    async read({
      kind = 'comments', url = '', bvid = '', limit, pageSize, maxNested: nestedArg,
      page = 1, cursor = '', pages = 1, maxPages, pagination = 'auto',
    } = {}) {
      const wanted = KINDS[String(kind ?? '').toLowerCase()]
      const startPage = clampInt(page, 1, 10000, 1)
      const base = baseResult({ kind: wanted ?? String(kind ?? ''), bvid: '', now: now(), page: startPage })
      if (!wanted) return failed(base, 'unsupported_kind')
      const input = String(url ?? '').trim() || String(bvid ?? '').trim()
      const id = bvidFromInput(input)
      if (!id) {
        if (/^https?:\/\/b23\.tv\//i.test(input)) return failed(base, 'short_link_unsupported')
        if (/\/video\/av\d+/i.test(input)) return failed(base, 'av_unsupported')
        return failed(base, 'no_bvid')
      }
      const modeArg = String(pagination ?? 'auto').trim().toLowerCase() || 'auto'
      if (modeArg !== 'auto' && modeArg !== 'page' && modeArg !== 'cursor') return failed({ ...base, bvid: id }, 'bad_pagination')
      const cursorText = String(cursor ?? '').trim()
      const mode = modeArg === 'cursor' || (modeArg === 'auto' && cursorText) ? 'cursor' : 'page'
      const resultBase = { ...base, kind: wanted, bvid: id }
      const topLimit = clampInt(limit ?? pageSize, 1, MAX_COMMENTS, 8)
      const nestedLimit = clampInt(nestedArg ?? adapterMaxNested, 0, MAX_NESTED, adapterMaxNested)
      const pageCap = clampInt(pages ?? maxPages, 1, MAX_COMMENT_PAGES, 1)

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
      const fetched = await readCommentPages({
        mode,
        size: topLimit,
        maxNested: nestedLimit,
        maxPages: pageCap,
        startPage,
        startCursor: cursorText,
        request: ({ page: p, cursor: c }) => (mode === 'cursor' ? loadCommentCursor(aid, topLimit, c) : loadCommentPage(aid, topLimit, p)),
      })
      if (!fetched.ok) {
        return failed(resultBase, fetched.reason, {
          detail: fetched.detail,
          apiCode: fetched.apiCode,
          pagesFetched: fetched.pagesFetched ?? 0,
          ...(wanted === 'detail' ? { video } : {}),
        })
      }

      const comments = fetched.comments
      const withMeta = {
        ...resultBase,
        ok: true,
        total: comments.total,
        pagesFetched: fetched.pagesFetched,
        hasMore: fetched.hasMore,
        nextPage: fetched.nextPage,
        nextCursor: fetched.nextCursor,
        deduped: comments.deduped,
      }
      if (wanted === 'comments') return commentsOnlyResult(withMeta, comments)
      return {
        ...withMeta,
        video,
        comments,
        text: buildDetailText(video, comments),
        count: comments.items.length,
        items: comments.items.map((x) => x.text).filter(Boolean),
      }
    },
  }
}
