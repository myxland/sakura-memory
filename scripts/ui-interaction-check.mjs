#!/usr/bin/env node
/** v63 UI 交互冒烟：人物模式、卡片详情、参数/Embedding。 */
import { chromium } from 'playwright-core'

const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const p = b.contexts()[0].pages()[0]
const results = []
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); console.log('✅', name) } catch (e) { results.push({ name, ok: false, error: e.message }); console.log('❌', name, e.message) } }

await p.setViewportSize({ width: 1280, height: 900 })
await check('打开人物卡管理', async () => {
  await p.getByText('人物卡管理', { exact: false }).first().click({ timeout: 5000 })
  await p.waitForTimeout(500)
  const back = p.getByText('← 返回', { exact: true }).first()
  if (await back.count()) await back.click()
  const cardsTab = p.getByRole('button', { name: '人物卡', exact: true }).first()
  if (await cardsTab.count()) await cardsTab.click()
  await p.waitForTimeout(500)
})
await check('人物模式切换', async () => {
  const exit = p.getByRole('button', { name: '管理模式', exact: true }).first()
  if (await exit.count()) await exit.click()
  const enter = p.getByRole('button', { name: '人物模式', exact: true }).first()
  if (!(await enter.count())) throw new Error('没有人物模式按钮')
  await enter.click()
  await p.waitForTimeout(700)
  if (!(await p.locator('[data-persona-home]').count())) throw new Error('没有人物首页')
})
await check('管理模式切回', async () => {
  const exit = p.getByRole('button', { name: '管理模式', exact: true }).first()
  if (!(await exit.count())) throw new Error('没有管理模式按钮')
  await exit.click()
  await p.waitForTimeout(300)
})
await check('打开卡片详情', async () => {
  const d = p.getByText('详情', { exact: true }).first()
  await d.click({ timeout: 5000 })
  await p.waitForTimeout(500)
  const tabs = await p.locator('[aria-label="人物卡详情页签"]').count()
  if (!tabs) throw new Error('没有详情页签')
})
await check('全局参数页有 Embedding', async () => {
  await p.getByRole('button', { name: '参数', exact: true }).first().click({ timeout: 5000 })
  await p.waitForTimeout(500)
  const n = await p.locator('[data-embedding-config]').count()
  if (!n) throw new Error('参数页没有 Embedding 配置')
})
await p.screenshot({ path: 'docs/evals/screenshots/v63-ui-smoke.png' })
console.log(JSON.stringify({ ok: results.every((x) => x.ok), results }))
await b.close()
process.exit(results.every((x) => x.ok) ? 0 : 1)
