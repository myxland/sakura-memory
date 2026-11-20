#!/usr/bin/env node
/**
 * A2 真实对话 runner：同卡、同脚本，跑基线/学习层两份 5 轮试点。
 * 需要 DSH 已开 9222，且已加载 learnChatEval。
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'

const rounds = Number(process.argv[2] ?? 5)
const cardArg = process.argv[3] ?? ''
const outDir = 'test-report'
fs.mkdirSync(outDir, { recursive: true })

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222')
const page = browser.contexts()[0].pages().find((p) => p.url().startsWith('dsh-app://')) ?? browser.contexts()[0].pages()[0]
const list = await page.evaluate(async () => (await fetch('api/dsh-mind/cards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'list' }) })).json())
const card = cardArg || list.cards?.[0]?.id
if (!card) throw new Error('no card')

async function run(learned) {
  const r = await page.evaluate(async ({ cardId, learned, rounds }) => {
    const req = fetch('api/dsh-mind/cards', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'learnChatEval', id: cardId, learned, rounds }),
    }).then(async (res) => ({ status: res.status, body: await res.json() }))
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 600000))
    return Promise.race([req, timeout])
  }, { cardId: card, learned, rounds })
  const file = path.join(outDir, learned ? 'chat-learned.json' : 'chat-baseline.json')
  fs.writeFileSync(file, JSON.stringify(r, null, 2))
  return { file, ok: r.body?.ok, rounds: r.body?.rounds, error: r.body?.error ?? r.error, timeout: r.timeout }
}

console.log(JSON.stringify({ card, baseline: await run(false) }, null, 2))
console.log(JSON.stringify({ card, learned: await run(true) }, null, 2))
await browser.close()
