/** 来源识别与通用正文归一化（NGA / B 站 / 知乎 / 贴吧 / 网页）。 */
export function sourceOf(url) {
  let host = ''
  try { host = new URL(String(url)).hostname.toLowerCase() } catch { return 'web' }
  if (host.endsWith('tieba.baidu.com')) return 'tieba'
  if (host.endsWith('zhihu.com')) return 'zhihu'
  if (host.endsWith('nga.cn') || host.endsWith('ngabbs.com')) return 'nga'
  if (host.endsWith('bilibili.com') || host === 'b23.tv') return 'bilibili'
  return 'web'
}

const KNOWLEDGE_HOSTS = ['developer.mozilla.org', 'wikipedia.org', 'wikiwand.com', 'baike.baidu.com', 'docs.python.org', 'nodejs.org', 'developer.apple.com']

export function isKnowledgeSite(url) {
  try {
    const host = new URL(String(url)).hostname.toLowerCase()
    return KNOWLEDGE_HOSTS.some((h) => host === h || host.endsWith('.' + h))
  } catch { return false }
}

export function extractTitle(html, fallback = '') {
  const s = String(html ?? '')
  const og = s.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
  const t = s.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return String(og?.[1] ?? t?.[1] ?? fallback ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
}

export function extractAuthor(html) {
  const s = String(html ?? '')
  const m = s.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i)
    ?? s.match(/"author"\s*:\s*"([^"]{1,40})"/)
  return String(m?.[1] ?? '').trim().slice(0, 80)
}

function strip(html) {
  return String(html ?? '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
}

function siteText(html, source) {
  const s = String(html ?? '')
  if (source === 'nga') {
    const posts = [...s.matchAll(/<div[^>]+class=["'][^"']*postcontent[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)].map((m) => strip(m[1])).filter(Boolean)
    if (posts.length) return posts.join('\n')
  }
  if (source === 'zhihu') {
    const rich = [...s.matchAll(/<div[^>]+class=["'][^"']*RichText[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)].map((m) => strip(m[1])).filter(Boolean)
    if (rich.length) return rich.join('\n')
  }
  if (source === 'bilibili') {
    const m = s.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/)
    if (m) {
      try {
        const data = JSON.parse(m[1])
        const v = data?.videoData ?? {}
        const tags = Array.isArray(v.tags) ? v.tags.join(' ') : ''
        return [v.title, v.tname, v.desc, tags].filter(Boolean).join('\n')
      } catch { /* ignore */ }
    }
  }
  return s
}

export function normalizeArticle({ url = '', html = '', source = '', title = '' } = {}) {
  const src = source || sourceOf(url)
  return {
    source: src,
    url: String(url),
    title: extractTitle(html, title),
    author: extractAuthor(html),
    text: siteText(html, src),
  }
}
