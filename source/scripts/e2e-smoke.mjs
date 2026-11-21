#!/usr/bin/env node
/**
 * U1 真机 UI smoke（需要 DSH 以 --remote-debugging-port=9222 启动）。
 * 只读：打开人物卡面板 → 第一张卡详情 → 断言四个页签 + 截图。
 */
import fs from 'node:fs'
import { chromium } from 'playwright-core'

const port = process.env.DSH_CDP_PORT ?? '9222'
const outDir = 'test-report'
fs.mkdirSync(outDir, { recursive: true })
let browser
try {
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
  const ctx = browser.contexts()[0]
  const page = ctx.pages().find((p) => p.url().startsWith('dsh-app://')) ?? ctx.pages()[0]
  if (!page) throw new Error('no page')
  await page.bringToFront()
  await page.reload()
  await page.waitForTimeout(1500)
  const body = page.locator('body')
  const initial = await body.innerText({ timeout: 5000 })
  if (!initial.includes('人物卡管理')) throw new Error('找不到「人物卡管理」入口')
  const panel = page.getByText('人物卡管理', { exact: true }).first()
  await panel.click()
  await page.waitForTimeout(800)
  const listText = await body.innerText({ timeout: 5000 })
  if (!listText.includes('新建') && !listText.includes('Details')) throw new Error('人物卡面板未打开')
  const search = page.getByPlaceholder('搜索卡/记忆/人物 (Ctrl+K)')
  if (await search.count()) {
    await search.first().fill('小樱')
    await page.waitForTimeout(800)
    if (!(await body.innerText()).includes('小樱')) throw new Error('搜索无结果')
    await page.screenshot({ path: outDir + '/u1-search.png', fullPage: false })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
  const details = page.getByText('详情', { exact: true })
  if (await details.count() === 0) throw new Error('没有「详情」按钮')
  await details.first().click()
  await page.waitForTimeout(1200)
  const detailText = await body.innerText({ timeout: 5000 })
  for (const tab of ['概览', '记忆', '关系', '更多']) {
    if (!detailText.includes(tab)) throw new Error('详情缺少页签：' + tab)
  }
  await page.getByText('更多', { exact: true }).last().click()
  await page.waitForTimeout(400)
  await page.getByText('成长状态', { exact: true }).last().click()
  await page.waitForTimeout(700)
  const growText = await body.innerText({ timeout: 5000 })
  for (const tab of ['长期的事', '今天', '维护工具', '她的学习']) {
    if (!growText.includes(tab)) throw new Error('成长页缺少：' + tab)
  }
  await page.screenshot({ path: outDir + '/u1-detail.png', fullPage: false })
  fs.writeFileSync(outDir + '/u1-detail.txt', detailText)
  console.log('U1 OK: 详情页签可见')
} catch (error) {
  console.error('U1 FAIL:', String(error.message).split('\n')[0])
  process.exitCode = 1
} finally {
  try { await browser?.close() } catch { /* ignore */ }
}
