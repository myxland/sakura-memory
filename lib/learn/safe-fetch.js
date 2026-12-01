/** 公开 URL 抓取：只允许 http(s)，拒绝内网，重定向逐跳校验。 */
export function isPublicHttpUrl(raw) {
  let u
  try { u = new URL(String(raw)) } catch { return false }
  if (!/^https?:$/.test(u.protocol)) return false
  const host = u.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false
  if (host === '::1' || host.startsWith('[')) return false
  return true
}

export async function fetchPublicText(raw, { fetchImpl = globalThis.fetch, timeoutMs = 15000, maxHops = 4 } = {}) {
  let current = String(raw)
  for (let hop = 0; hop < maxHops; hop += 1) {
    if (!isPublicHttpUrl(current)) return { ok: false, reason: 'unsafe_url' }
    let res
    try {
      res = await fetchImpl(current, {
        headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124', 'accept-language': 'zh-CN,zh;q=0.9' },
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.max(1000, Number(timeoutMs) || 15000)),
      })
    } catch (error) { return { ok: false, reason: String(error.message ?? error) } }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.('location')
      if (!loc) return { ok: false, reason: 'redirect_no_location' }
      try { current = new URL(loc, current).toString() } catch { return { ok: false, reason: 'bad_redirect' } }
      continue
    }
    if (!res.ok) return { ok: false, reason: 'http_' + res.status }
    return { ok: true, text: await res.text(), finalUrl: current }
  }
  return { ok: false, reason: 'too_many_redirects' }
}
