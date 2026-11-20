/**
 * 贴吧只读适配器（Phase 1）。
 *
 * 只抓公开页面：吧列表 + 帖子首楼。不登录、不带 Cookie、不绕验证码。
 * 站点结构会变；解析失败时返回空数组并给 reason，不抛给上层。
 */
const BASE = 'https://tieba.baidu.com'

export function forumUrl(kw, page = 1) {
  const name = encodeURIComponent(String(kw ?? '').trim())
  const pn = Math.max(1, Number(page) || 1)
  return `${BASE}/f?kw=${name}&pn=${pn}`
}

export function threadUrl(tid) {
  return `${BASE}/p/${encodeURIComponent(String(tid ?? ''))}`
}

function stripTags(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 解析吧帖子列表。返回 [{tid,title,url,author,replyCount,excerpt}] */
export function parseForum(html) {
  const text = String(html ?? '')
  const items = []
  const seen = new Set()
  // 现代列表：data-field 里带 id/title
  const reField = /data-field="([^"]+)"/g
  let m
  while ((m = reField.exec(text))) {
    let raw = m[1].replace(/&quot;/g, '"')
    try {
      const obj = JSON.parse(raw)
      const tid = obj.id ?? obj.tid
      if (!tid) continue
      const key = String(tid)
      if (seen.has(key)) continue
      seen.add(key)
      items.push({ tid: key, title: stripTags(String(obj.title ?? '')).trim() || '(无标题)', url: threadUrl(key), author: String(obj.author_name ?? obj.author ?? ''), replyCount: Number(obj.reply_num ?? 0) || 0, excerpt: '' })
    } catch {
      /* 忽略坏 JSON */
    }
  }
  // 兜底 1：旧版标题链接
  if (items.length === 0) {
    const reLink = /href="\/p\/(\d+)"[^>]*class="[^"]*j_th_tit[^"]*"[^>]*>([\s\S]*?)<\/a>/g
    while ((m = reLink.exec(text))) {
      const tid = m[1]
      if (seen.has(tid)) continue
      seen.add(tid)
      items.push({ tid, title: stripTags(m[2]) || '(无标题)', url: threadUrl(tid), author: '', replyCount: 0, excerpt: '' })
    }
  }
  // 兜底 2：新版 Vue 列表，帖子链接是绝对地址，标题在 thread-title 内
  if (items.length === 0) {
    const reAbs = /<a[^>]+href="(?:https?:\/\/tieba\.baidu\.com)?\/p\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g
    while ((m = reAbs.exec(text))) {
      const tid = m[1]
      if (seen.has(tid)) continue
      const title = stripTags(m[2]).replace(/\s+/g, ' ').trim()
      if (!title || title.length < 2) continue
      seen.add(tid)
      items.push({ tid, title: title.slice(0, 120), url: threadUrl(tid), author: '', replyCount: 0, excerpt: '' })
    }
  }
  return items.slice(0, 50)
}

/** 解析帖子页：标题 + 首楼正文。 */
export function parseThread(html) {
  const text = String(html ?? '')
  const titleM = /<h1[^>]*class="[^"]*core_title_txt[^"]*"[^>]*>([\s\S]*?)<\/h1>/.exec(text) ?? /<title>([\s\S]*?)<\/title>/.exec(text)
  const bodyM = /<div[^>]*class="[^"]*d_post_content[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(text)
  return {
    title: titleM ? stripTags(titleM[1]).replace(/_贴吧.*$/u, '').trim() : '',
    body: bodyM ? stripTags(bodyM[1]).slice(0, 5000) : '',
  }
}

async function fetchHtml(url, { fetchImpl = globalThis.fetch, timeoutMs = 15000, headers = {} } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch 不可用')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), Math.max(1000, Number(timeoutMs) || 15000))
  try {
    const res = await fetchImpl(url, {
      signal: ctrl.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
        'accept-language': 'zh-CN,zh;q=0.9',
        ...headers,
      },
    })
    if (!res.ok) return { ok: false, reason: `http_${res.status}`, html: '' }
    const html = await res.text()
    return { ok: true, html }
  } catch (error) {
    return { ok: false, reason: error.name === 'AbortError' ? 'timeout' : String(error.message ?? error), html: '' }
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchForum(kw, { page = 1, fetchImpl, timeoutMs, cookie = '' } = {}) {
  const url = forumUrl(kw, page)
  const r = await fetchHtml(url, { fetchImpl, timeoutMs, headers: cookie ? { cookie: String(cookie) } : {} })
  if (!r.ok) return { ok: false, reason: r.reason, items: [], url }
  const items = parseForum(r.html)
  return { ok: true, items, url, reason: items.length ? null : 'empty_or_unrecognized' }
}

export async function fetchThread(tid, { fetchImpl, timeoutMs, cookie = '' } = {}) {
  const url = threadUrl(tid)
  const r = await fetchHtml(url, { fetchImpl, timeoutMs, headers: cookie ? { cookie: String(cookie) } : {} })
  if (!r.ok) return { ok: false, reason: r.reason, url }
  return { ok: true, url, ...parseThread(r.html) }
}

const AGGRESSIVE = ['傻', '滚', '喷', '垃圾', '有病', '装', '恶心', '闭嘴']
const FRIENDLY = ['谢谢', '喜欢', '支持', '可爱', '写得', '加油']

/** 回复语气：friendly / neutral / aggressive（只做粗分，不代替审核）。 */
export function classifyReplyTone(text) {
  const s = String(text ?? '')
  if (AGGRESSIVE.some((w) => s.includes(w))) return 'aggressive'
  if (FRIENDLY.some((w) => s.includes(w))) return 'friendly'
  return 'neutral'
}

/** 解析帖子回复：作者 + 正文 + 语气；解析不到给空数组。 */
export function parseThreadReplies(html) {
  const text = String(html ?? '')
  const out = []
  const seen = new Set()
  const reField = /data-field="([^"]+)"/g
  let m
  while ((m = reField.exec(text))) {
    let obj = null
    try { obj = JSON.parse(m[1].replace(/&quot;/g, '"')) } catch { continue }
    const content = obj?.content ?? {}
    const body = stripTags(content.content ?? content.content_text ?? '').slice(0, 1000)
    if (!body) continue
    const pid = String(content.post_id ?? content.id ?? out.length)
    if (seen.has(pid)) continue
    seen.add(pid)
    const author = String(obj?.author?.user_name ?? obj?.author?.name ?? '').trim()
    out.push({ id: pid, author, text: body, tone: classifyReplyTone(body), floor: Number(content.floor ?? 0) || 0 })
  }
  if (out.length === 0) {
    const reBody = /<div[^>]*class="[^"]*d_post_content[^"]*"[^>]*>([\s\S]*?)<\/div>/g
    while ((m = reBody.exec(text))) {
      const body = stripTags(m[1]).slice(0, 1000)
      if (body) out.push({ id: 'f' + out.length, author: '', text: body, tone: classifyReplyTone(body), floor: 0 })
    }
  }
  return out.slice(0, 30)
}

/** 抓帖子回复页；带 Cookie 时透传。 */
export async function fetchThreadReplies(tid, { page = 1, fetchImpl, timeoutMs, cookie = '' } = {}) {
  const pn = Math.max(1, Number(page) || 1)
  const url = threadUrl(tid) + '?pn=' + pn
  const r = await fetchHtml(url, { fetchImpl, timeoutMs, headers: cookie ? { cookie: String(cookie) } : {} })
  if (!r.ok) return { ok: false, reason: r.reason, url }
  return { ok: true, url, replies: parseThreadReplies(r.html) }
}
