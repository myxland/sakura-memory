#!/usr/bin/env node
/**
 * v42 清单 32：CI 纳入真实 E2E（真实浏览器 / 真实宿主 UI）。
 *
 * 原则：
 *   - 没有浏览器或宿主（DSH 未以 --remote-debugging-port=9222 启动）→ **明确 SKIP 并写原因**，
 *     不伪造 pass；
 *   - 有环境 → 连接真实页面，做只读断言（不 reload、不点击、不改视口），并出一张稳定截图；
 *   - 想跑交互式全流程（会 reload + 点击）：加 `--full` 或 `DSH_LIVE_E2E_FULL=1`，
 *     复用既有 `scripts/e2e-smoke.mjs`。
 *
 * 环境变量：
 *   DSH_CDP_PORT         CDP 端口，默认 9222
 *   DSH_LIVE_E2E=0       显式关闭（skip 并说明，不计 pass）
 *   DSH_LIVE_E2E=1       显式要求运行（环境缺失仍 skip，不伪造）
 *   DSH_E2E_EXPECT_TEXT  期望出现的真实入口文案，默认「人物卡管理」
 *
 * 用法：
 *   node test/accept/e2e-live.mjs            # CI 用：只读
 *   node test/accept/e2e-live.mjs --full     # 环境就绪时的完整入口（会点击 UI）
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describeProbe, probeCdp, readLiveGate } from '../tools/live-env.mjs'
import { stableScreenshot } from '../tools/visual-stable.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const wantsFull = process.argv.includes('--full') || String(process.env.DSH_LIVE_E2E_FULL ?? '') === '1'
const gate = readLiveGate('DSH_LIVE_E2E')
const expectedText = String(process.env.DSH_E2E_EXPECT_TEXT ?? '人物卡管理')
const outDir = path.join(root, 'test-report', 'e2e-live')

let pass = 0
let fail = 0
let skip = 0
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
const skipped = (name, reason) => {
  skip += 1
  console.log(`- ⏭️ SKIP ${name}：${reason}（未执行，不计 pass）`)
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (actual, expected, m) => {
  if (actual !== expected) throw new Error(`${m}: 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`)
}

const CHECKS = [
  'E2E-0 环境探测（真实浏览器 / 宿主页面）',
  'E2E-1 连接真实 dsh-app 页面',
  'E2E-2 真实 UI 已渲染且是本插件入口',
  'E2E-3 宿主模块加载器可用',
  'E2E-4 稳定截图成功且页面状态未变（只读）',
]

console.log('# 真实 E2E（v42-32）')
console.log(`- 环境开关：${gate.reason}`)

if (gate.mode === 'disabled') {
  for (const name of CHECKS) skipped(name, `DSH_LIVE_E2E 显式关闭（${gate.raw || '0'}）`)
} else {
  const probe = await probeCdp({ port: process.env.DSH_CDP_PORT ?? '9222' })
  if (!probe.ok) {
    const reason = describeProbe(probe)
    for (const name of CHECKS) skipped(name, reason)
  } else {
    await check(CHECKS[0], () => {
      assert(probe.hasPlaywright, 'playwright-core 不可用')
      assert(probe.appPage && probe.appPage.url.startsWith('dsh-app://'), '没有 dsh-app 页面')
      return probe.endpoint
    })

    let browser = null
    let page = null
    try {
      const { chromium } = await import('playwright-core')
      browser = await chromium.connectOverCDP(probe.endpoint)
      const pages = browser.contexts().flatMap((ctx) => ctx.pages())
      page = pages.find((candidate) => candidate.url().startsWith('dsh-app://')) ?? null
    } catch (error) {
      const reason = `connect_failed: ${String(error?.message ?? error).split('\n')[0].slice(0, 160)}`
      for (const name of CHECKS.slice(1)) skipped(name, reason)
    }

    if (browser && page) {
      const beforeUrl = page.url()
      await check(CHECKS[1], () => {
        assert(page.url().startsWith('dsh-app://'), '页面 URL 不是 dsh-app://：' + page.url())
        return page.url()
      })

      await check(CHECKS[2], async () => {
        const body = await page.locator('body').innerText({ timeout: 5000 })
        assert(body.length > 1000, `页面正文过短（${body.length} 字符），可能未渲染`)
        assert(body.includes(expectedText), `真实 UI 里找不到入口文案「${expectedText}」`)
        return `${body.length} 字符，含「${expectedText}」`
      })

      await check(CHECKS[3], async () => {
        const loader = await page.evaluate(() => {
          const instance = globalThis.__ModuleLoader__
          return {
            has: Boolean(instance) && typeof instance === 'object',
            load: typeof instance?.load === 'function',
            keys: Object.keys(instance ?? {}).slice(0, 8),
          }
        })
        assert(loader.has, 'window.__ModuleLoader__ 不存在')
        assert(loader.load, 'window.__ModuleLoader__.load 不是函数，宿主契约不成立')
        return loader.keys.join(',')
      })

      await check(CHECKS[4], async () => {
        fs.mkdirSync(outDir, { recursive: true })
        const file = path.join(outDir, 'live.png')
        const shot = await stableScreenshot(page, {
          path: file,
          setViewport: false,
          injectCss: false,
          masks: false,
          freezeAnimations: false,
          scroll: false,
        })
        assert(fs.existsSync(file), '截图文件没有落盘')
        assert(shot.bytes > 5000, `截图过小（${shot.bytes} 字节），可能不是真实渲染`)
        assert(/^[0-9a-f]{64}$/.test(String(shot.sha256)), 'sha256 异常')
        eq(shot.screenshot.animations, 'disabled', '截图参数未冻结动画')
        eq(page.url(), beforeUrl, '只读断言不应改变页面 URL')
        const manifest = {
          at: new Date().toISOString(),
          endpoint: probe.endpoint,
          browser: probe.browserVersion,
          url: page.url(),
          file: path.relative(root, file),
          bytes: shot.bytes,
          sha256: shot.sha256,
          readOnly: true,
        }
        fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
        return `${shot.bytes} 字节，sha256 ${String(shot.sha256).slice(0, 12)}…`
      })

      if (wantsFull) {
        await check('E2E-5 交互式全流程 smoke（--full：会 reload + 点击）', () => {
          const result = spawnSync(process.execPath, [path.join('scripts', 'e2e-smoke.mjs')], { cwd: root, encoding: 'utf8', timeout: 120000 })
          const output = ((result.stdout ?? '') + (result.stderr ?? '')).trim()
          assert(result.status === 0, `scripts/e2e-smoke.mjs 退出 ${result.status}：${output.split('\n').slice(-3).join(' | ')}`)
          return output.split('\n').slice(-1)[0]
        })
      } else {
        console.log('- ℹ️ E2E-5 交互式全流程未启用（需要 --full 或 DSH_LIVE_E2E_FULL=1；不计入合计）')
      }
    } else if (browser) {
      for (const name of CHECKS.slice(1)) skipped(name, 'no_dsh_app_page：已连接但未找到 dsh-app:// 页面（页面可能刚切换/关闭）')
    }
    // 不用 browser.close()：connectOverCDP 下关闭可能影响真实宿主；进程退出即断开。
  }
}

const total = pass + fail + skip
console.log(`\n合计 ${total} 项：pass ${pass} / fail ${fail} / skip ${skip}`)
if (skip > 0) console.log(`（${skip} 项因环境缺失/显式关闭被 SKIP，未计 pass；环境就绪后重跑本文件即可）`)
process.exit(fail ? 1 : 0)
