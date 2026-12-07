#!/usr/bin/env node
/** v63 视觉基线：宽/移/深色/人物模式。 */
import { chromium } from 'playwright-core'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve('docs', 'evals', 'screenshots')
const file = path.join(root, 'baseline-v63.json')
fs.mkdirSync(root, { recursive: true })
const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const p = b.contexts()[0].pages()[0]
const items = []
async function shot(name, width, height) {
  await p.setViewportSize({ width, height })
  await p.waitForTimeout(350)
  const buf = await p.screenshot({ path: path.join(root, name) })
  items.push({ name, width, height, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length })
}
await p.getByText('人物卡管理', { exact: false }).first().click().catch(() => {})
await p.waitForTimeout(500)
await shot('v63-wide-light.png', 1280, 900)
await p.locator('[aria-label="主题"]').first().click().catch(() => {})
await p.locator('[aria-label="主题"]').first().click().catch(() => {})
await shot('v63-wide-dark.png', 1280, 900)
await shot('v63-mobile-dark.png', 390, 844)
const mode = p.getByRole('button', { name: '人物模式', exact: true }).first()
if (await mode.count()) { await mode.click(); await p.waitForTimeout(400) }
await shot('v63-persona-home.png', 1280, 900)
fs.writeFileSync(file, JSON.stringify({ version: 63, at: new Date().toISOString(), items }, null, 2))
console.log(JSON.stringify({ ok: true, file, items }, null, 2))
await b.close()
