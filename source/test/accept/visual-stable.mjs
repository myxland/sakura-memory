#!/usr/bin/env node
/**
 * v42 清单 35：视觉回归稳定化（test/tools/visual-stable.mjs）。
 *
 * 有浏览器时用真实 page 调用；没有浏览器时：
 *   - 静态校验冻结 CSS / 默认视口 / 遮罩选择器；
 *   - 用假 page 校验截图前处理函数的调用顺序与参数；
 *   - 静态确认该工具不 import playwright（没有浏览器也能用）。
 * 这不等于像素回归已通过：像素基线仍需要真实浏览器（见报告“未完成点”）。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import {
  DEFAULT_MASKS,
  STABLE_CSS,
  VIEWPORT_LIMITS,
  VISUAL_VIEWPORT,
  buildMaskSelectors,
  buildScreenshotOptions,
  buildStabilizePlan,
  freezeInPage,
  normalizeViewport,
  stabilizePage,
  stableScreenshot,
} from '../tools/visual-stable.mjs'

let pass = 0
let fail = 0
const check = async (name, fn) => {
  try {
    await fn()
    pass += 1
    console.log(`- ✅ ${name}`)
  } catch (error) {
    fail += 1
    console.log(`- ❌ ${name}：${error.message}`)
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (actual, expected, m) => {
  const a = JSON.stringify(actual)
  const b = JSON.stringify(expected)
  if (a !== b) throw new Error(`${m}: 期望 ${b}，实际 ${a}`)
}

const TOOL_URL = new URL('../tools/visual-stable.mjs', import.meta.url)
const TOOL_SRC = fs.readFileSync(TOOL_URL, 'utf8')

function fakePage({ screenshotBuffer = Buffer.from('fake-png-bytes-0123456789'), evaluateResult = null } = {}) {
  const calls = []
  const page = {
    calls,
    setViewportSize: async (viewport) => {
      calls.push({ fn: 'setViewportSize', viewport })
    },
    addStyleTag: async (options) => {
      calls.push({ fn: 'addStyleTag', options })
    },
    evaluate: async (fn, arg) => {
      calls.push({ fn: 'evaluate', name: fn.name, arg })
      return evaluateResult ?? { animations: 3, fonts: true, scrolled: Boolean(arg?.scroll), href: 'dsh-app://app/' }
    },
    waitForTimeout: async (ms) => {
      calls.push({ fn: 'waitForTimeout', ms })
    },
    locator: (selector) => ({ selector, __locator: true }),
    screenshot: async (options) => {
      calls.push({ fn: 'screenshot', options })
      return screenshotBuffer
    },
  }
  return page
}
const callNames = (page) => page.calls.map((c) => c.fn)

await check('VS-1 工具不 import playwright / 不在 import 时触碰浏览器', () => {
  const importLines = TOOL_SRC.split('\n').filter((line) => /^\s*import\s/.test(line))
  for (const line of importLines) assert(!/playwright/i.test(line), '不应静态 import playwright：' + line.trim())
  assert(!/require\(\s*['"]playwright/.test(TOOL_SRC), '不应 require playwright')
  assert(!/chromium\.launch|connectOverCDP/.test(TOOL_SRC), '工具不应自己启动/连接浏览器')
})

await check('VS-2 冻结 CSS：animation / transition / caret 全部禁用', () => {
  for (const fragment of ['animation: none !important', 'transition: none !important', 'caret-color: transparent !important']) {
    assert(STABLE_CSS.includes(fragment), '缺冻结片段：' + fragment)
  }
  assert(STABLE_CSS.includes('*::before') && STABLE_CSS.includes('*::after'), '伪元素也要冻结')
})

await check('VS-3 冻结 CSS：关闭平滑滚动并隐藏动态媒体/占位区', () => {
  assert(/scroll-behavior:\s*auto\s*!important/.test(STABLE_CSS), 'scroll-behavior auto')
  for (const selector of ['video', '[data-visual-dynamic]', '.dsh-visual-dynamic']) {
    assert(STABLE_CSS.includes(selector), '应隐藏 ' + selector)
  }
})

await check('VS-4 默认固定视口 1280×800 @1x', () => {
  eq(VISUAL_VIEWPORT, { width: 1280, height: 800 }, '常量')
  eq(normalizeViewport(), { width: 1280, height: 800, dpr: 1 }, '默认值')
  eq(normalizeViewport({ width: 1440, height: 900 }), { width: 1440, height: 900, dpr: 1 }, '自定义值')
})

await check('VS-5 视口夹取与取整：超界/小数/非法值', () => {
  eq(normalizeViewport({ width: 10, height: 10 }), { width: VIEWPORT_LIMITS.minWidth, height: VIEWPORT_LIMITS.minHeight, dpr: 1 }, '过小夹取')
  eq(normalizeViewport({ width: 99999, height: 99999 }), { width: VIEWPORT_LIMITS.maxWidth, height: VIEWPORT_LIMITS.maxHeight, dpr: 1 }, '过大夹取')
  eq(normalizeViewport({ width: 1280.6, height: 800.4 }), { width: 1281, height: 800, dpr: 1 }, '取整')
  eq(normalizeViewport({ width: 'bad', height: null }), { width: 1280, height: 800, dpr: 1 }, '非法值回退')
})

await check('VS-6 dpr 夹取在 1–3 之间', () => {
  eq(normalizeViewport({ dpr: 0.5 }).dpr, 1, '过小')
  eq(normalizeViewport({ dpr: 8 }).dpr, 3, '过大')
  eq(normalizeViewport({ dpr: 2 }).dpr, 2, '正常')
  eq(normalizeViewport({ dpr: 1.337 }).dpr, 1.34, '保留两位')
})

await check('VS-7 默认遮罩选择器 + extra 去重且保序', () => {
  const selectors = buildMaskSelectors()
  eq(selectors, [...DEFAULT_MASKS], '默认集合')
  assert(selectors.includes('[data-visual-dynamic]') && selectors.includes('.dsh-toast'), '关键动态区')
  const withExtra = buildMaskSelectors({ extra: ['.dsh-toast', '  .custom-live  ', ''] })
  eq(withExtra.slice(-1), ['.custom-live'], 'extra 追加在末尾')
  eq(new Set(withExtra).size, withExtra.length, '无重复')
  eq(withExtra.filter((s) => s === '.dsh-toast').length, 1, '.dsh-toast 只出现一次（默认项优先）')
})

await check('VS-8 masks:false 关闭遮罩', () => {
  eq(buildMaskSelectors({ masks: false, extra: ['.x'] }), [], '关闭后为空')
  eq(buildStabilizePlan({ masks: false }).maskSelectors, [], 'plan 里也为空')
})

await check('VS-9 plan 确定性：同输入深相等、可 JSON 往返、截图参数固定', () => {
  const a = buildStabilizePlan({ viewport: { width: 1280, height: 800 }, settleMs: 120 })
  const b = buildStabilizePlan({ viewport: { width: 1280, height: 800 }, settleMs: 120 })
  eq(a, b, '同输入')
  eq(JSON.parse(JSON.stringify(a)), a, 'JSON 往返')
  eq(a.screenshot.animations, 'disabled', 'animations')
  eq(a.screenshot.caret, 'hide', 'caret')
  eq(a.screenshot.scale, 'css', 'scale')
  eq(a.screenshot.fullPage, false, 'fullPage')
})

await check('VS-10 调用方不能放宽稳定化截图参数', () => {
  const plan = buildStabilizePlan({ screenshot: { animations: 'allow', caret: 'initial', scale: 'device', fullPage: true } })
  eq(plan.screenshot.animations, 'disabled', 'animations 强制')
  eq(plan.screenshot.caret, 'hide', 'caret 强制')
  eq(plan.screenshot.scale, 'css', 'scale 强制')
  eq(plan.screenshot.fullPage, false, 'fullPage 强制')
})

await check('VS-11 extraCss 追加在默认冻结 CSS 之后', () => {
  const plan = buildStabilizePlan({ extraCss: '  .room-banner { display: none !important; }  ' })
  assert(plan.css.startsWith(STABLE_CSS), '默认 CSS 在前')
  assert(plan.css.includes('.room-banner { display: none !important; }'), '额外 CSS 保留')
  assert(!plan.css.includes('   \n'), '没有多余空行')
  eq(buildStabilizePlan({}).css, STABLE_CSS, '无 extra 时等于默认')
})

await check('VS-12 buildScreenshotOptions：固定视口有 clip，passive 无 clip，可显式传对象', () => {
  const active = buildStabilizePlan({ viewport: { width: 1024, height: 768 } })
  eq(buildScreenshotOptions(active).clip, { x: 0, y: 0, width: 1024, height: 768 }, 'active clip')
  const passive = buildStabilizePlan({ setViewport: false })
  assert(!('clip' in buildScreenshotOptions(passive)), 'passive 不裁切')
  eq(buildScreenshotOptions(active, { clip: { x: 10, y: 20, width: 300, height: 200 } }).clip, { x: 10, y: 20, width: 300, height: 200 }, '自定义 clip')
  assert(!('clip' in buildScreenshotOptions(active, { clip: false })), 'clip:false 关闭')
})

await check('VS-13 stabilizePage（active）：固定视口 → 注入 CSS → 冻结动画 → settle', async () => {
  const page = fakePage()
  const report = await stabilizePage(page, { viewport: { width: 1024, height: 768 }, settleMs: 120 })
  eq(callNames(page), ['setViewportSize', 'addStyleTag', 'evaluate', 'waitForTimeout'], '调用顺序')
  eq(page.calls[0].viewport, { width: 1024, height: 768 }, '视口参数')
  assert(page.calls[1].options.content.startsWith(STABLE_CSS), '注入冻结 CSS')
  eq(page.calls[2].name, 'freezeInPage', '注入冻结动画函数')
  eq(page.calls[2].arg, { scroll: false }, '默认不滚动')
  eq(page.calls[3].ms, 120, 'settle')
  eq(report.applied, { viewport: true, css: true, animations: 3, scrolled: false, settled: true }, 'applied')
})

await check('VS-14 stabilizePage（passive）：不改视口、不注入样式，但仍暂停动画', async () => {
  const page = fakePage()
  const report = await stabilizePage(page, { setViewport: false, injectCss: false, settleMs: 0 })
  eq(callNames(page), ['evaluate'], '只做页面内冻结')
  eq(report.applied.viewport, false, '未改视口')
  eq(report.applied.css, false, '未注入 CSS')
  eq(report.applied.settled, false, 'settleMs=0 不等待')
  eq(report.plan.viewport, { width: 1280, height: 800, dpr: 1 }, '计划仍固定视口')
})

await check('VS-15 stableScreenshot（active）：固定参数 + clip + 遮罩 + sha256/bytes', async () => {
  const buffer = Buffer.from('fake-png-bytes-0123456789')
  const page = fakePage({ screenshotBuffer: buffer })
  const shot = await stableScreenshot(page, { path: 'test-report/visual/x.png', viewport: { width: 1024, height: 768 }, settleMs: 0 })
  const screenshotCall = page.calls.find((c) => c.fn === 'screenshot')
  assert(screenshotCall, '应调用 screenshot')
  const opts = screenshotCall.options
  eq(opts.path, 'test-report/visual/x.png', 'path 透传')
  eq(opts.animations, 'disabled', 'animations')
  eq(opts.caret, 'hide', 'caret')
  eq(opts.scale, 'css', 'scale')
  eq(opts.fullPage, false, 'fullPage')
  eq(opts.clip, { x: 0, y: 0, width: 1024, height: 768 }, 'clip')
  eq(opts.mask.length, DEFAULT_MASKS.length, '遮罩数量')
  eq(opts.mask.map((l) => l.selector), [...DEFAULT_MASKS], '遮罩选择器')
  eq(shot.sha256, crypto.createHash('sha256').update(buffer).digest('hex'), 'sha256')
  eq(shot.bytes, buffer.length, 'bytes')
  assert(!('mask' in shot.screenshot), '返回的纯参数不含 Locator（可 JSON 化）')
})

await check('VS-16 stableScreenshot（passive）：实时 GUI 只读截图不裁切、可关遮罩', async () => {
  const page = fakePage()
  const shot = await stableScreenshot(page, { path: 'test-report/visual/live.png', setViewport: false, injectCss: false, masks: false, scroll: false })
  const opts = page.calls.find((c) => c.fn === 'screenshot').options
  assert(!('clip' in opts), '不裁切')
  assert(!('mask' in opts), '不遮罩')
  eq(opts.animations, 'disabled', '仍冻结动画')
  eq(shot.sha256.length, 64, 'sha256')
})

await check('VS-17 settleMs 夹取：负数为 0、过大约 5000，0 时不等待', async () => {
  eq(buildStabilizePlan({ settleMs: -10 }).settleMs, 0, '负数')
  eq(buildStabilizePlan({ settleMs: 999999 }).settleMs, 5000, '过大')
  eq(buildStabilizePlan({ settleMs: 'abc' }).settleMs, 0, '非法')
  const page = fakePage()
  await stabilizePage(page, { settleMs: 0 })
  assert(!callNames(page).includes('waitForTimeout'), '0 不等待')
})

await check('VS-18 freezeInPage：无浏览器时安全返回，浏览器内会暂停动画并滚回顶部', async () => {
  const result = await freezeInPage()
  eq(result.animations, 0, 'Node 下无动画')
  eq(result.scrolled, false, '未滚动')
  eq(result.fonts, false, '无字体 API')
  const src = freezeInPage.toString()
  for (const fragment of ['getAnimations', '.pause()', 'scrollTo(0, 0)', 'fonts', 'setAttribute']) {
    assert(src.includes(fragment), '冻结函数缺片段：' + fragment)
  }
  const scrolled = await freezeInPage({ scroll: true })
  eq(scrolled.scrolled, false, 'Node 下没有 scrollTo 也不报错')
})

await check('VS-19 假 page 缺可选 API 时降级：只传 addStyleTag 也能工作', async () => {
  const calls = []
  const minimal = {
    addStyleTag: async (options) => {
      calls.push(options.content)
    },
  }
  const report = await stabilizePage(minimal, { settleMs: 50 })
  eq(report.applied, { viewport: false, css: true, animations: null, scrolled: false, settled: false }, '降级')
  eq(calls.length, 1, '注入一次 CSS')
})

await check('VS-20 freezeAnimations:false：只交给 Playwright 截图参数，不改活页面动画状态', async () => {
  const page = fakePage()
  const report = await stabilizePage(page, { setViewport: false, injectCss: false, masks: false, freezeAnimations: false })
  eq(callNames(page), [], '不调用 page.evaluate')
  eq(report.applied.animations, null, '未执行页面内冻结')
  eq(report.plan.freezeAnimations, false, 'plan 记录')
  const shot = await stableScreenshot(page, { setViewport: false, injectCss: false, masks: false, freezeAnimations: false })
  const opts = page.calls.find((c) => c.fn === 'screenshot').options
  eq(opts.animations, 'disabled', '截图参数仍冻结动画')
  assert(shot.sha256.length === 64, 'sha256')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
