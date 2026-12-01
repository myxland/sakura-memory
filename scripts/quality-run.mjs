#!/usr/bin/env node
/**
 * A1 真实抽取 runner：依次把语料送给 learnBrowse，记录返回，不做评分。
 * 需要 DSH 已开 9222，且当前页面已加载 dsh-mind。
 * 用法：node scripts/quality-run.mjs [--limit 5] [--card <id>] [--out test-report/quality-raw.json]
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { CORPUS } from './quality-corpus.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const offset = Math.max(0, Number(arg('--offset', 0)) || 0)
const limit = Math.max(1, Math.min(CORPUS.length - offset, Number(arg('--limit', CORPUS.length)) || CORPUS.length))
const cardArg = arg('--card', '')
const out = arg('--out', path.join('test-report', 'quality-raw.json'))
fs.mkdirSync(path.dirname(out), { recursive: true })

const browser = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.DSH_CDP_PORT ?? '9222'))
const page = browser.contexts()[0].pages().find((p) => p.url().startsWith('dsh-app://')) ?? browser.contexts()[0].pages()[0]
if (!page) throw new Error('no DSH page')

const cards = await page.evaluate(async () => {
  const r = await fetch('api/dsh-mind/cards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'list' }) })
  return r.json()
})
const card = cardArg || cards.cards?.[0]?.id
if (!card) throw new Error('no card')

const results = []
for (let i = 0; i < limit; i += 1) {
  const url = CORPUS[offset + i]
  process.stderr.write(`[${i + 1}/${limit}] ${url}\n`)
  let value
  try {
    value = await page.evaluate(async ({ cardId, u }) => {
      const run = fetch('api/dsh-mind/cards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'learnBrowse', id: cardId, url: u }),
      }).then(async (r) => ({ status: r.status, body: await r.json() }))
      const timeout = new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 120000))
      return Promise.race([run, timeout])
    }, { cardId: card, u: url })
  } catch (error) { value = { error: String(error.message ?? error) } }
  results.push({ url, ...value })
  fs.writeFileSync(out, JSON.stringify({ card, at: new Date().toISOString(), results }, null, 2))
}
await browser.close()

const ok = results.filter((r) => r.body?.ok)
const stored = results.reduce((n, r) => n + (r.body?.stored ?? 0), 0)
console.log(JSON.stringify({ card, total: results.length, ok: ok.length, stored, out }, null, 2))
