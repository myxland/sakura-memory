#!/usr/bin/env node
/** v47 UI 截图基线：capture 记录，check 比对尺寸/哈希。 */
import { chromium } from 'playwright-core'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve('docs', 'evals', 'screenshots')
const baselineFile = path.join(root, 'baseline-v47.json')
const mode = process.argv[2] ?? 'check'
fs.mkdirSync(root, { recursive: true })

async function shot(name, width, height) {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
  const p = b.contexts()[0].pages()[0]
  await p.setViewportSize({ width, height })
  await p.waitForTimeout(400)
  const buf = await p.screenshot({ path: path.join(root, name) })
  await b.close()
  return { name, width, height, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length }
}

if (mode === 'capture') {
  const items = [
    await shot('v47-baseline-wide.png', 1280, 900),
    await shot('v47-baseline-mobile.png', 390, 844),
  ]
  fs.writeFileSync(baselineFile, JSON.stringify({ version: 1, at: new Date().toISOString(), items }, null, 2))
  console.log(JSON.stringify({ ok: true, baselineFile, items }, null, 2))
} else {
  if (!fs.existsSync(baselineFile)) { console.error('no baseline; run --capture'); process.exit(1) }
  const base = JSON.parse(fs.readFileSync(baselineFile, 'utf8'))
  let bad = 0
  for (const x of base.items) {
    const now = await shot(x.name.replace('.png', '.check.png'), x.width, x.height)
    const same = now.sha256 === x.sha256
    if (!same) bad += 1
    console.log(JSON.stringify({ name: x.name, same, expected: x.sha256.slice(0, 12), actual: now.sha256.slice(0, 12) }))
  }
  process.exit(bad ? 1 : 0)
}
