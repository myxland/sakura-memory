/**
 * 贴吧登录态、我的帖子、发帖。
 *
 * 只做协议层；不绕验证码，不伪造登录。失败如实返回。
 * 真实发帖必须同时满足：外出开 + 发言开 + 审核关 + 有 Cookie + 拿到 tbs。
 */
const BASE = 'https://tieba.baidu.com'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'

async function getText(url, { cookie = '', fetchImpl, timeoutMs = 15000, headers = {} } = {}) {
  const f = fetchImpl ?? fetch
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), Math.max(1000, Number(timeoutMs) || 15000))
  try {
    const res = await f(url, {
      headers: {
        'user-agent': UA,
        'accept-language': 'zh-CN,zh;q=0.9',
        ...(cookie ? { cookie: String(cookie) } : {}),
        ...headers,
      },
      signal: ctrl.signal,
      redirect: 'follow',
    })
    if (!res.ok) return { ok: false, reason: 'http_' + res.status }
    return { ok: true, text: await res.text() }
  } catch (error) {
    return { ok: false, reason: error.name === 'AbortError' ? 'timeout' : String(error.message ?? error) }
  } finally {
    clearTimeout(timer)
  }
}

/** 登录态：/dc/common/tbs 返回 {is_login, tbs}。 */
export async function fetchLoginStatus({ cookie = '', fetchImpl, timeoutMs } = {}) {
  if (!cookie) return { ok: true, loggedIn: false, reason: 'no_cookie' }
  const r = await getText(BASE + '/dc/common/tbs', { cookie, fetchImpl, timeoutMs })
  if (!r.ok) return { ok: false, loggedIn: false, reason: r.reason }
  try {
    const data = JSON.parse(r.text)
    let isLogin = Number(data.is_login) === 1
    const tbs = data.tbs ? String(data.tbs) : ''
    let reason = isLogin ? 'ok' : 'not_logged_in'
    // /dc/common/tbs 对有效 BDUSS 也可能返回 is_login=0；用 newmoindex 复核。
    if (!isLogin) {
      const me = await getText(BASE + '/mo/q/newmoindex?need_user=1', { cookie, fetchImpl, timeoutMs })
      if (me.ok) {
        try { const j = JSON.parse(me.text); if (j?.data?.is_login === true || String(j?.data?.is_login) === '1') { isLogin = true; reason = 'ok_newmoindex' } } catch { /* keep false */ }
      }
    }
    return { ok: true, loggedIn: isLogin, isLogin, tbs, reason }
  } catch {
    return { ok: false, loggedIn: false, reason: 'bad_json' }
  }
}

/** 我的帖子：从「我的贴子」页解析 /p/ 链接。 */
export function parseMyThreads(html) {
  const text = String(html ?? '')
  const out = []
  const seen = new Set()
  const re = /href="https?:\/\/tieba\.baidu\.com\/p\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g
  let m
  while ((m = re.exec(text))) {
    const tid = m[1]
    if (seen.has(tid)) continue
    seen.add(tid)
    const title = m[2].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim()
    if (!title) continue
    out.push({ tid, title, url: BASE + '/p/' + tid })
  }
  return out.slice(0, 30)
}

export async function fetchMyThreads({ cookie = '', fetchImpl, timeoutMs } = {}) {
  if (!cookie) return { ok: true, threads: [], reason: 'no_cookie' }
  const r = await getText(BASE + '/i/i/my_tie', { cookie, fetchImpl, timeoutMs })
  if (!r.ok) return { ok: false, reason: r.reason }
  return { ok: true, threads: parseMyThreads(r.text) }
}

/** 发帖（回复）。只负责提交，不判断业务开关；调用方必须已检查。 */
/** 发帖前检查：太长/挑衅/链接/隐私，只给提醒，不替代审核。 */
export function checkPostTone(text) {
  const s = String(text ?? '').trim()
  const issues = []
  if (!s) issues.push('empty')
  if (s.length > 500) issues.push('too_long')
  if (/傻|滚|喷|垃圾|有病|闭嘴/.test(s)) issues.push('aggressive')
  if (/https?:\/\//.test(s)) issues.push('link')
  if (/\b1[3-9]\d{9}\b|@[\w.-]+\.[a-z]{2,}/i.test(s)) issues.push('personal_info')
  return { ok: issues.length === 0, issues }
}

export async function postReply({ forum, tid, content, cookie, tbs, replyTo, fetchImpl, timeoutMs } = {}) {
  const kw = String(forum ?? '').trim()
  const text = String(content ?? '').trim()
  if (!kw || !text) return { ok: false, reason: 'missing_forum_or_content' }
  if (!cookie) return { ok: false, reason: 'no_cookie' }
  if (!tbs) return { ok: false, reason: 'no_tbs' }
  const f = fetchImpl ?? fetch
  const body = new URLSearchParams({ ie: 'utf-8', kw, content: text.slice(0, 2000), tbs: String(tbs), ...(tid ? { tid: String(tid) } : {}), ...(replyTo ? { quote_id: String(replyTo) } : {}) })
  try {
    const res = await f(BASE + '/f/commit/post/add', {
      method: 'POST',
      headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', cookie: String(cookie) },
      body,
    })
    if (!res.ok) return { ok: false, reason: 'http_' + res.status }
    const t = await res.text()
    let data = null
    try { data = JSON.parse(t) } catch { data = null }
    if (data && Number(data.no) !== 0) return { ok: false, reason: 'server_reject', code: data.no, message: data.error ?? data.error_msg ?? '' }
    return { ok: true, raw: data ?? { text: t.slice(0, 200) } }
  } catch (error) {
    return { ok: false, reason: String(error.message ?? error) }
  }
}
