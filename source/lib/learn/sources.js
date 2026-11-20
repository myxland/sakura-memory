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

export function normalizeArticle({ url = '', html = '', source = '', title = '' } = {}) {
  const src = source || sourceOf(url)
  return {
    source: src,
    url: String(url),
    title: extractTitle(html, title),
    author: extractAuthor(html),
    text: String(html ?? ''),
  }
}
