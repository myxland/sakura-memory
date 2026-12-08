/**
 * 视觉回归稳定化（v42 清单 35）。
 *
 * 提供截图前处理函数：
 *   - 冻结 CSS 动画 / 过渡 / 光标闪烁；
 *   - 用固定视口（默认 1280×800 @1x）和固定截图参数；
 *   - 对动态区域（时间、toast、spinner、`[data-visual-dynamic]`）做遮罩；
 *   - 暂停 Web Animations 并等字体就绪。
 *
 * 重要：本模块**不 import playwright**，也不在 import 时触碰浏览器。
 * 只有把 `page` 传进来才会操作页面；没有浏览器时可用
 * `buildStabilizePlan()` / `buildScreenshotOptions()` 做静态校验。
 *
 * 用法（视觉基线脚本）：
 *   import { stableScreenshot } from '../tools/visual-stable.mjs'
 *   const shot = await stableScreenshot(page, {
 *     path: 'test-report/visual/card-list.png',
 *     viewport: { width: 1280, height: 800 },
 *     scroll: true,
 *     settleMs: 120,
 *   })
 *   // shot.sha256 写进 manifest，做像素/哈希对比
 *
 * 实时 GUI 只读截图（不改宿主视口、不注入样式）：
 *   stableScreenshot(page, { path, setViewport: false, injectCss: false, masks: false })
 */

import crypto from 'node:crypto'

/** 默认固定视口：与 e2e-smoke / visual-baseline 既有截图一致。 */
export const VISUAL_VIEWPORT = Object.freeze({ width: 1280, height: 800 })

export const VIEWPORT_LIMITS = Object.freeze({
  minWidth: 320,
  maxWidth: 3840,
  minHeight: 240,
  maxHeight: 2160,
  minDpr: 1,
  maxDpr: 3,
})

/** 冻结动画/过渡/光标/平滑滚动，并隐藏天然会变的媒体与占位区。 */
export const STABLE_CSS = [
  '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }',
  'html { scroll-behavior: auto !important; }',
  'video, [data-visual-dynamic], .dsh-visual-dynamic { visibility: hidden !important; }',
].join('\n')

/** 默认遮罩选择器：截图上打码，避免时间/浮层/加载态造成像素漂移。 */
export const DEFAULT_MASKS = Object.freeze([
  '[data-visual-dynamic]',
  '.dsh-visual-dynamic',
  '.dsh-toast',
  '.dsh-spinner',
  '[data-dsh-time]',
  'time[datetime]',
])

function clampInt(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function clampNumber(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100))
}

/** 固定视口：宽高取整并夹取，dpr 默认 1。 */
export function normalizeViewport(input = {}) {
  const src = input && typeof input === 'object' ? input : {}
  return {
    width: clampInt(src.width, VIEWPORT_LIMITS.minWidth, VIEWPORT_LIMITS.maxWidth, VISUAL_VIEWPORT.width),
    height: clampInt(src.height, VIEWPORT_LIMITS.minHeight, VIEWPORT_LIMITS.maxHeight, VISUAL_VIEWPORT.height),
    dpr: clampNumber(src.dpr, VIEWPORT_LIMITS.minDpr, VIEWPORT_LIMITS.maxDpr, 1),
  }
}

/** 遮罩选择器：默认集合 + 额外项，去重且保持顺序；`masks:false` 返回空。 */
export function buildMaskSelectors({ masks = true, extra = [] } = {}) {
  if (masks === false) return []
  const out = []
  const seen = new Set()
  const extraList = Array.isArray(extra) ? extra : [extra]
  for (const raw of [...DEFAULT_MASKS, ...extraList]) {
    const selector = String(raw ?? '').trim()
    if (!selector || seen.has(selector)) continue
    seen.add(selector)
    out.push(selector)
  }
  return out
}

/**
 * 生成可复现的稳定化计划（纯函数，无浏览器）。
 * 计划本身可 JSON 序列化，便于写进测试报告做对账。
 */
export function buildStabilizePlan({
  viewport,
  extraCss = '',
  masks = true,
  maskExtra = [],
  settleMs = 0,
  injectCss = true,
  setViewport = true,
  scroll = false,
  freezeAnimations = true,
  screenshot = {},
} = {}) {
  const cssExtra = String(extraCss ?? '').trim()
  const userShot = screenshot && typeof screenshot === 'object' ? screenshot : {}
  return {
    viewport: normalizeViewport(viewport),
    css: cssExtra ? `${STABLE_CSS}\n${cssExtra}` : STABLE_CSS,
    maskSelectors: buildMaskSelectors({ masks, extra: maskExtra }),
    settleMs: clampInt(settleMs, 0, 5000, 0),
    injectCss: injectCss !== false,
    setViewport: setViewport !== false,
    scroll: scroll === true,
    freezeAnimations: freezeAnimations !== false,
    screenshot: {
      ...userShot,
      // 稳定化参数不允许被调用方放宽：动画/光标/缩放/整页都强制固定
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      fullPage: false,
    },
  }
}

/** 截图参数：固定视口模式下加 clip，保证裁的是同一块区域。支持传 false 关闭或传对象自定义。 */
export function buildScreenshotOptions(plan, { clip } = {}) {
  const options = { ...plan.screenshot }
  if (clip === false) return options
  if (clip && typeof clip === 'object') {
    options.clip = {
      x: Math.max(0, Math.round(Number(clip.x) || 0)),
      y: Math.max(0, Math.round(Number(clip.y) || 0)),
      width: Math.max(1, Math.round(Number(clip.width) || plan.viewport.width)),
      height: Math.max(1, Math.round(Number(clip.height) || plan.viewport.height)),
    }
    return options
  }
  const useClip = clip === undefined ? plan.setViewport : clip === true
  if (useClip) {
    options.clip = { x: 0, y: 0, width: plan.viewport.width, height: plan.viewport.height }
  }
  return options
}

/**
 * 在页面内执行（会被 Playwright 序列化后注入浏览器）：
 * 暂停所有 Web Animations、写稳定标记、可选滚回顶部、等字体。
 * 在 Node 里直接调用也安全（没有 document 时只返回静态结果）。
 */
export async function freezeInPage(arg = {}) {
  const { scroll = false, attr = 'data-visual-stable' } = arg && typeof arg === 'object' ? arg : {}
  const doc = globalThis.document
  let animations = 0
  try {
    const list = typeof doc?.getAnimations === 'function' ? doc.getAnimations() : []
    animations = list.length
    for (const animation of list) {
      try {
        animation.pause()
      } catch {
        /* 单个动画暂停失败不影响整体 */
      }
    }
  } catch {
    /* ignore */
  }
  const root = doc?.documentElement
  if (root && typeof root.setAttribute === 'function') {
    try {
      root.setAttribute(attr, '1')
    } catch {
      /* ignore */
    }
  }
  let scrolled = false
  if (scroll && typeof globalThis.scrollTo === 'function') {
    try {
      globalThis.scrollTo(0, 0)
      scrolled = true
    } catch {
      /* ignore */
    }
  }
  let fonts = false
  try {
    if (doc?.fonts?.ready) {
      await doc.fonts.ready
      fonts = true
    }
  } catch {
    /* 字体加载失败不阻塞截图 */
  }
  return { animations, fonts, scrolled, href: globalThis.location?.href ?? null }
}

/**
 * 截图前处理：固定视口 → 注入冻结 CSS → 暂停动画/等字体 → 等待 settle。
 * 只调用 page 上存在的 API，便于用假 page 做无浏览器测试。
 */
export async function stabilizePage(page, options = {}) {
  const plan = buildStabilizePlan(options)
  const applied = { viewport: false, css: false, animations: null, scrolled: false, settled: false }
  if (plan.setViewport && typeof page?.setViewportSize === 'function') {
    await page.setViewportSize({ width: plan.viewport.width, height: plan.viewport.height })
    applied.viewport = true
  }
  if (plan.injectCss && typeof page?.addStyleTag === 'function') {
    await page.addStyleTag({ content: plan.css })
    applied.css = true
  }
  if (plan.freezeAnimations && typeof page?.evaluate === 'function') {
    const result = await page.evaluate(freezeInPage, { scroll: plan.scroll })
    applied.animations = result?.animations ?? null
    applied.scrolled = Boolean(result?.scrolled)
  }
  if (plan.settleMs > 0 && typeof page?.waitForTimeout === 'function') {
    await page.waitForTimeout(plan.settleMs)
    applied.settled = true
  }
  return { stable: true, applied, plan }
}

/**
 * 稳定截图：返回哈希与字节数，供视觉基线 manifest 对比。
 * 传入 `path` 时由 Playwright 落盘；缓冲区仍会用来算 sha256。
 */
export async function stableScreenshot(page, { path = null, clip, ...options } = {}) {
  const report = await stabilizePage(page, options)
  const shotOptions = buildScreenshotOptions(report.plan, { clip })
  const maskLocators = []
  if (report.plan.maskSelectors.length > 0 && typeof page?.locator === 'function') {
    for (const selector of report.plan.maskSelectors) {
      try {
        maskLocators.push(page.locator(selector))
      } catch {
        /* 选择器非法时跳过遮罩，不阻塞截图 */
      }
    }
  }
  if (maskLocators.length > 0) shotOptions.mask = maskLocators
  const publicOptions = { ...shotOptions }
  delete publicOptions.mask
  const target = path ? { ...shotOptions, path, timeout: 120000 } : { ...shotOptions, timeout: 120000 }
  const buffer = await page.screenshot(target)
  const bytes = buffer?.length ?? 0
  const sha256 = buffer ? crypto.createHash('sha256').update(buffer).digest('hex') : null
  return { ...report, path, bytes, sha256, screenshot: publicOptions }
}
