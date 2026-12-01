/**
 * 真实环境探测（v42 清单 32/33 共用）。
 *
 * 只做只读探测：CDP HTTP 端点 + `playwright-core` 是否可 import。
 * 不连接浏览器、不打开页面、不发模型请求。
 *
 * 判据（缺一不可）：
 *   - 能 import playwright-core（否则无法驱动浏览器）
 *   - `http://127.0.0.1:<port>/json/version` 可用（DSH 以 --remote-debugging-port 启动）
 *   - `/json/list` 里至少有一个 `dsh-app://` 页面（真实宿主 UI）
 */

const DEFAULT_PORT = '9222'

function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms)
  return undefined
}

export function cdpEndpoint(port = DEFAULT_PORT) {
  return `http://127.0.0.1:${String(port).trim() || DEFAULT_PORT}`
}

/**
 * @returns {Promise<{
 *   ok: boolean, endpoint: string, port: string, hasPlaywright: boolean,
 *   browserVersion: string|null, pageCount: number,
 *   appPage: { url: string, title: string, id: string }|null,
 *   reasons: Array<{ code: string, detail: string }>,
 *   checkedAt: string,
 * }>}
 */
export async function probeCdp({
  port = process.env.DSH_CDP_PORT ?? DEFAULT_PORT,
  timeoutMs = 1500,
  fetchImpl = globalThis.fetch,
  playwrightLoader = () => import('playwright-core'),
} = {}) {
  const reasons = []
  const endpoint = cdpEndpoint(port)
  const result = {
    ok: false,
    endpoint,
    port: String(port),
    hasPlaywright: false,
    browserVersion: null,
    pageCount: 0,
    appPage: null,
    reasons,
    checkedAt: new Date().toISOString(),
  }

  try {
    const mod = await playwrightLoader()
    result.hasPlaywright = Boolean(mod?.chromium)
    if (!result.hasPlaywright) reasons.push({ code: 'playwright_missing', detail: 'playwright-core 已安装但没有 chromium 导出' })
  } catch (error) {
    reasons.push({ code: 'playwright_missing', detail: String(error?.message ?? error).slice(0, 120) })
  }

  if (typeof fetchImpl !== 'function') {
    reasons.push({ code: 'fetch_missing', detail: '当前 Node 没有 fetch，无法探测 CDP' })
    return result
  }

  const request = async (pathName) => {
    const response = await fetchImpl(endpoint + pathName, { signal: timeoutSignal(timeoutMs) })
    if (!response?.ok) throw new Error(`HTTP ${response?.status ?? '?'}`)
    return response.json()
  }

  try {
    const version = await request('/json/version')
    result.browserVersion = String(version?.Browser ?? version?.['Browser'] ?? 'unknown')
  } catch (error) {
    reasons.push({ code: 'cdp_unreachable', detail: `GET ${endpoint}/json/version 失败：${String(error?.message ?? error).slice(0, 120)}` })
    return result
  }

  let pages = []
  try {
    const list = await request('/json/list')
    pages = Array.isArray(list) ? list : []
  } catch (error) {
    reasons.push({ code: 'cdp_list_unreachable', detail: `GET ${endpoint}/json/list 失败：${String(error?.message ?? error).slice(0, 120)}` })
    return result
  }
  result.pageCount = pages.length
  const appPage = pages.find((page) => String(page?.url ?? '').startsWith('dsh-app://')) ?? null
  if (!appPage) {
    const urls = pages.slice(0, 3).map((page) => String(page?.url ?? '').slice(0, 80)).join(', ')
    reasons.push({ code: 'no_dsh_app_page', detail: `共 ${pages.length} 个页面，没有 dsh-app:// 页面${urls ? `（${urls}）` : ''}` })
    return result
  }
  result.appPage = {
    url: String(appPage.url ?? ''),
    title: String(appPage.title ?? '').slice(0, 120),
    id: String(appPage.id ?? ''),
  }
  result.ok = result.hasPlaywright && reasons.length === 0
  return result
}

/** 把探测结果压成一行原因，写进 skip 行。 */
export function describeProbe(probe) {
  if (!probe) return 'probe_empty'
  if (probe.ok) return `CDP ${probe.endpoint} 可用（${probe.browserVersion}）；页面 ${probe.appPage?.url ?? '?'}`
  const reasons = (probe.reasons ?? []).map((reason) => `${reason.code}: ${reason.detail}`)
  return reasons.length > 0 ? reasons.join('；') : 'unknown_unavailable'
}

/** 环境开关：0/false/off 关闭；1/true/on 显式启用；未设置 = auto。 */
export function readLiveGate(envVar, env = process.env) {
  const raw = String(env?.[envVar] ?? '').trim().toLowerCase()
  if (['0', 'false', 'off', 'no'].includes(raw)) return { mode: 'disabled', raw, reason: `${envVar}=${raw}（显式关闭）` }
  if (['1', 'true', 'on', 'yes'].includes(raw)) return { mode: 'required', raw, reason: `${envVar}=${raw}（显式启用）` }
  return { mode: 'auto', raw: '', reason: `${envVar} 未设置（auto）` }
}
