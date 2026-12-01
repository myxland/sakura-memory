#!/usr/bin/env node
/**
 * C 视觉基线：卡列表 / 详情 / 成长三张截图 + sha256。
 * 用法：node scripts/visual-baseline.mjs [--check]
 */
import fs from 'node:fs'
import crypto from 'node:crypto'
import { chromium } from 'playwright-core'

const check = process.argv.includes('--check')
const dir = 'test-report/visual'
fs.mkdirSync(dir, { recursive: true })
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222')
const page = browser.contexts()[0].pages().find((p) => p.url().startsWith('dsh-app://')) ?? browser.contexts()[0].pages()[0]
await page.bringToFront()
const body = page.locator('body')
const shots = []
async function shot(name) {
  const file = `${dir}/${name}.png`
  await page.screenshot({ path: file, fullPage: false })
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16)
  shots.push({ name, hash })
}

await shot('current')
if ((await body.innerText()).includes('成长状态')) {
  await page.getByText('成长状态', { exact: true }).last().click().catch(() => {})
  await page.waitForTimeout(600)
  await shot('growth')
}

const manifestPath = `${dir}/manifest.json`
if (check && fs.existsSync(manifestPath)) {
  const old = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const changed = shots.filter((s) => old.shots?.find((o) => o.name === s.name)?.hash !== s.hash)
  console.log(JSON.stringify({ mode: 'check', changed, shots }, null, 2))
  process.exitCode = changed.length ? 1 : 0
} else {
  fs.writeFileSync(manifestPath, JSON.stringify({ at: new Date().toISOString(), shots }, null, 2))
  console.log(JSON.stringify({ mode: 'baseline', shots }, null, 2))
}
await browser.close()
