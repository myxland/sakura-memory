#!/usr/bin/env node
/** v49 UI 像素门禁：Playwright 截图 + 仓库 visual-diff.py 阈值比较。 */
import { chromium } from 'playwright-core'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve('docs', 'evals', 'screenshots')
const baseline = path.join(root, 'baseline')
const current = path.join(root, 'current')
fs.mkdirSync(baseline, { recursive: true })
fs.mkdirSync(current, { recursive: true })
const threshold = process.argv[2] ?? '0.25'

async function shot(name, width, height) {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
  const p = b.contexts()[0].pages()[0]
  try { await p.getByText('人物卡管理', { exact: false }).first().click({ timeout: 2000 }) } catch {}
  await p.waitForTimeout(500)
  await p.setViewportSize({ width, height })
  await p.waitForTimeout(400)
  await p.screenshot({ path: path.join(current, name) })
  await b.close()
}

await shot('v47-baseline-wide.png', 1280, 900)
await shot('v47-baseline-mobile.png', 390, 844)
const r = spawnSync('python', ['scripts/visual-diff.py', baseline, current, threshold], { encoding: 'utf8' })
console.log(r.stdout || '')
if (r.stderr) console.error(r.stderr)
process.exit(r.status ?? 1)
