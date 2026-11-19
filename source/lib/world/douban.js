/**
 * 豆瓣小组只读适配（P2）：只解析公开列表，不登录、不绕验证。
 */
const BASE = 'https://www.douban.com'

export function groupUrl(id, page = 1) {
  return `${BASE}/group/${encodeURIComponent(String(id ?? ''))}/discussion?start=${(Math.max(1, Number(page) || 1) - 1) * 25}`
}

export function parseGroupTopics(html) {
  const text = String(html ?? '')
  const out = []
  const seen = new Set()
  const re = /href="https:\/\/www\.douban\.com\/group\/topic\/(\d+)\/"[^>]*>([\s\S]*?)<\/a>/g
  let m
  while ((m = re.exec(text))) {
    const tid = m[1]
    if (seen.has(tid)) continue
    seen.add(tid)
    const title = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    if (title) out.push({ site: 'douban', tid, title, url: `${BASE}/group/topic/${tid}/` })
  }
  return out.slice(0, 30)
}

export async function fetchGroup(id, { page = 1, fetchImpl, timeoutMs = 15000 } = {}) {
  const f = fetchImpl ?? fetch
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), Math.max(1000, Number(timeoutMs) || 15000))
  try {
    const res = await f(groupUrl(id, page), {
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36' },
      signal: ctrl.signal,
    })
    if (!res.ok) return { ok: false, reason: 'http_' + res.status }
    return { ok: true, items: parseGroupTopics(await res.text()), url: groupUrl(id, page) }
  } catch (error) {
    return { ok: false, reason: error.name === 'AbortError' ? 'timeout' : String(error.message ?? error) }
  } finally {
    clearTimeout(timer)
  }
}
