#!/usr/bin/env node
/** v55 补齐 HMB 简单 80 题：秦吏 39 + 毛选 41，用本地全文。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { createMind } from '../lib/api.js'

const HB = process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench'
const books = {
  秦吏: { file: HB + '/corpus/qinli.utf8.txt', re: /^第\d+章[^\n]*/gm },
  毛选: { file: HB + '/corpus/maoxuan.utf8.txt', re: /^第[0-9一二三四五六七八九十百千]+章[^\n]*/gm },
}
const all = JSON.parse(fs.readFileSync(HB + '/mcq/e2e-simple/题目_选择题_150.json', 'utf8'))
const qs = all.filter((q) => ['秦吏', '毛选'].includes(q.material))
console.log('missing total', qs.length, Object.fromEntries(['秦吏', '毛选'].map((k) => [k, qs.filter((q) => q.material === k).length])))

function splitBook(text, re) {
  const marks = [...text.matchAll(re)]
  const secs = []
  for (let i = 0; i < marks.length; i += 1) {
    const title = marks[i][0].trim()
    const start = marks[i].index
    const end = i + 1 < marks.length ? marks[i + 1].index : text.length
    secs.push({ title, text: text.slice(start, end) })
  }
  return secs
}
function chunksOf(secs) {
  const out = []
  for (const sec of secs) for (let i = 0; i < sec.text.length; i += 600) out.push({ title: sec.title, text: (sec.title + '：' + sec.text.slice(i, i + 600)) })
  return out
}

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222')
const page = browser.contexts()[0].pages()[0]
const results = []
for (const [material, cfg] of Object.entries(books)) {
  const text = fs.readFileSync(cfg.file, 'utf8')
  const chunks = chunksOf(splitBook(text, cfg.re))
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hms-' + material + '-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const idx = new Map()
  for (let i = 0; i < chunks.length; i += 1) {
    const r = m.memory.remember({ text: chunks[i].text, origin: 'imported', chapter: chunks[i].title, sourceRef: material })
    if (r.data?.id) idx.set(r.data.id, i)
  }
  console.log(material, 'chunks', chunks.length)
  const list = qs.filter((q) => q.material === material)
  for (let i = 0; i < list.length; i += 10) {
    const batch = list.slice(i, i + 10)
    const inputs = batch.map((q) => {
      const r = m.memory.recall({ query: q.question, k: 8 })
      const ids = (r.data?.hits ?? []).map((h) => idx.get(h.id)).filter(Number.isInteger)
      const seen = new Set(); const mat = []
      for (const id of ids) for (const j of [id - 1, id, id + 1]) if (j >= 0 && j < chunks.length && !seen.has(j)) { seen.add(j); mat.push(chunks[j].text) }
      return { id: q.qid, question: '材料：\n' + mat.join('\n').slice(0, 7000) + '\n\n问题：' + q.question, options: Object.values(q.options) }
    })
    const txt = await page.evaluate(async ({ questions }) => {
      const res = await fetch('api/dsh-mind/diagnostics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'evalPersona', questions }) })
      return await res.text()
    }, { questions: inputs })
    const j = JSON.parse(txt)
    for (let k = 0; k < batch.length; k += 1) results.push({ qid: batch[k].qid, material, pick: j.items?.[k]?.picked ?? '', answer: batch[k].answer })
    console.log(material, i + batch.length, '/', list.length)
  }
  m.close?.(); fs.rmSync(root, { recursive: true, force: true })
}
await browser.close()
const c = results.filter((x) => x.pick === x.answer).length
fs.writeFileSync(HB + '/sut/out_simple80_books.jsonl', results.map((x) => JSON.stringify(x)).join('\n') + '\n')
console.log(JSON.stringify({ total: results.length, correct: c, ratio: Number((c / results.length).toFixed(4)), empty: results.filter((x) => !x.pick).length, by: Object.fromEntries(['秦吏', '毛选'].map((k) => [k, results.filter((x) => x.material === k).reduce((a, x) => a + (x.pick === x.answer ? 1 : 0), 0)])) }))
