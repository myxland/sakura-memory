#!/usr/bin/env node
/** v52 检索 A/B：同一 38 题，只切开关。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { createMind } from '../lib/api.js'

const HB = process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench'
const qs = JSON.parse(fs.readFileSync(HB + '/mcq/e2e-simple/题目_选择题_150.json', 'utf8')).filter((q) => q.material === '蜂巢指南')
const corpus = fs.readFileSync(HB + '/corpus/语料.md', 'utf8')
const parts = corpus.split(/\n(?=## 第[一二三四五六七八九十百]+章)/)
const chunks = []
for (const sec of parts) {
  const title = (sec.match(/^## (第[^\n]+)/) ?? [])[1] ?? ''
  for (let i = 0; i < sec.length; i += 600) chunks.push((title ? title + '：' : '') + sec.slice(i, i + 600))
}
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222')
const page = browser.contexts()[0].pages()[0]
const configs = [
  { name: 'lexical', embedding: false, opts: {} },
  { name: 'embedding', embedding: true, opts: {} },
  { name: 'entity', embedding: false, opts: { entityExpansion: true } },
  { name: 'hybrid', embedding: false, opts: { hybrid: true } },
  { name: 'keyRerank', embedding: false, opts: { keyRerank: true } },
]

async function runConfig(cfg) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-' + cfg.name + '-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong', embedding: { enabled: cfg.embedding } })
  if (cfg.embedding) await m.embedding.init()
  for (const text of chunks) m.memory.remember({ text, origin: 'imported' })
  const out = []
  for (let i = 0; i < qs.length; i += 10) {
    const batch = qs.slice(i, i + 10)
    const inputs = batch.map((q) => {
      const r = m.memory.recall({ query: q.question, k: 8, ...cfg.opts })
      const mat = (r.data?.hits ?? []).map((h) => h.detail ?? h.gist ?? '').join('\n').slice(0, 5000)
      return { id: q.qid, question: '材料：\n' + mat + '\n\n问题：' + q.question, options: Object.values(q.options) }
    })
    const txt = await page.evaluate(async ({ questions }) => {
      const res = await fetch('api/dsh-mind/diagnostics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'evalPersona', questions }) })
      return await res.text()
    }, { questions: inputs })
    const j = JSON.parse(txt)
    for (let k = 0; k < batch.length; k += 1) out.push({ qid: batch[k].qid, pick: j.items?.[k]?.picked ?? '', answer: batch[k].answer })
  }
  m.close?.(); fs.rmSync(root, { recursive: true, force: true })
  const c = out.filter((x) => x.pick === x.answer).length
  fs.writeFileSync(HB + '/sut/ab_' + cfg.name + '.jsonl', out.map((x) => JSON.stringify(x)).join('\n') + '\n')
  console.log(cfg.name, c + '/' + out.length, (c / out.length * 100).toFixed(1), 'empty', out.filter((x) => !x.pick).length)
  return { name: cfg.name, correct: c, total: out.length, empty: out.filter((x) => !x.pick).length }
}

const rows = []
for (const cfg of configs) rows.push(await runConfig(cfg))
fs.writeFileSync(HB + '/sut/ab_retrieval.json', JSON.stringify(rows, null, 2))
console.log(JSON.stringify(rows))
await browser.close()
