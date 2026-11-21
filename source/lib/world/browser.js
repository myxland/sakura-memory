/**
 * 浏览器外出（Edge + playwright-core）。
 *
 * 用系统 Edge 的独立用户目录：用户手动登录一次，Cookie 留在 profile 里。
 * 不下载 Chromium；没有安装 playwright-core 时给出明确错误，不假装能用。
 */
import fs from 'node:fs'
import path from 'node:path'

const contexts = new Map()

export function edgeProfileDir(baseDir) {
  return path.join(String(baseDir), 'edge-profile')
}

async function defaultLaunch(profileDir, { headless = true } = {}) {
  let chromium
  try {
    ;({ chromium } = await import('playwright-core'))
  } catch {
    const err = new Error('playwright_missing')
    err.code = 'PLAYWRIGHT_MISSING'
    throw err
  }
  return chromium.launchPersistentContext(profileDir, {
    channel: 'msedge',
    headless,
    viewport: headless ? { width: 1280, height: 800 } : null,
    args: headless ? [] : ['--start-maximized'],
  })
}

async function getContext(profileDir, { headless, launch = defaultLaunch } = {}) {
  const key = path.resolve(profileDir)
  const cached = contexts.get(key)
  if (cached) return cached
  fs.mkdirSync(profileDir, { recursive: true })
  const ctx = await launch(profileDir, { headless })
  contexts.set(key, ctx)
  return ctx
}

/** 打开登录窗口（有头），页面停在贴吧；用户手动登录。 */
export async function openLogin(profileDir, { url = 'https://tieba.baidu.com/', launch = defaultLaunch } = {}) {
  const ctx = await getContext(profileDir, { headless: false, launch })
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  return { ok: true, url }
}

/** 用浏览器抓页面 HTML（默认无头；已有登录窗口时复用）。 */
export async function fetchHtml(profileDir, url, { headless = true, launch = defaultLaunch, timeoutMs = 20000, waitForSelector = '', settleMs = 0, scroll = false } = {}) {
  const ctx = await getContext(profileDir, { headless, launch })
  const page = await ctx.newPage()
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: Math.max(1000, Number(timeoutMs) || 20000) })
    // 贴吧列表是 JS 渲染：优先等帖子链接，等不到再给固定渲染时间
    if (waitForSelector) {
      try { await page.waitForSelector(waitForSelector, { timeout: 8000 }) } catch { /* ignore */ }
    }
    if (scroll) { try { await page.evaluate?.(() => window.scrollTo(0, document.body.scrollHeight)) } catch { /* ignore */ } }
    await page.waitForTimeout?.(settleMs > 0 ? settleMs : (waitForSelector ? 300 : 1200))
    return await page.content()
  } finally {
    try {
      await page.close()
    } catch {
      /* ignore */
    }
  }
}

/** 读取当前已打开登录窗口的 Cookie（只给 Host 用，不返回前端）。 */
export async function readCookies(profileDir, { urls = ['https://tieba.baidu.com'] } = {}) {
  const key = path.resolve(profileDir)
  let ctx = contexts.get(key)
  let own = false
  const read = async () => {
    const cookies = await ctx.cookies(urls)
    const header = cookies.map((c) => c.name + '=' + c.value).join('; ')
    const hasLogin = cookies.some((c) => c.name === 'BDUSS' || c.name === 'SESSDATA')
    return { ok: true, hasLogin, cookie: header, count: cookies.length }
  }
  if (ctx) {
    try { return await read() } catch { contexts.delete(key); ctx = null }
  }
  try {
    ctx = await defaultLaunch(key, { headless: true })
    own = true
    return await read()
  } catch (error) {
    return { ok: false, reason: error.message }
  } finally {
    if (own && ctx) { try { await ctx.close() } catch { /* ignore */ } }
  }
}

export async function closeBrowser(profileDir) {
  const key = path.resolve(profileDir)
  const ctx = contexts.get(key)
  contexts.delete(key)
  try {
    await ctx?.close()
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function browserStatus(profileDir) {
  return { open: contexts.has(path.resolve(profileDir)), profile: edgeProfileDir(profileDir) }
}
