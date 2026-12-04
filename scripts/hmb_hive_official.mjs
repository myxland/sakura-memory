#!/usr/bin/env node
/** v49 Hive 108 官方口径：显式 persona，按维度三轮，score_k 同题集。 */
import fs from 'node:fs'
import { chromium } from 'playwright-core'

const HB = process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench'
const bank = JSON.parse(fs.readFileSync(HB + '/mcq/persona/K_persona_consistency.json', 'utf8'))
const PERSONA = bank[0]?.persona?.['设定'] ?? ''
const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const p = b.contexts()[0].pages()[0]
const dims = []
const groups = {}
for (const q of bank) (groups[q.subface] ??= []).push(q)
const batches = Object.values(groups)
for (let i = 0; i < batches.length; i += 1) {
  const batch = batches[i]
  const r = await p.evaluate(async ({ hiveItems, persona }) => {
    const res = await fetch('/api/dsh-mind/diagnostics', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'evalRound', heartItems: [], hiveItems, heartLimit: 1, hiveLimit: 12, persona, temperature: 0 }),
    })
    return await res.text()
  }, { hiveItems: batch, persona: PERSONA })
  const j = JSON.parse(r)
  for (const d of j.hive?.dimensions ?? []) dims.push(d)
  console.log('dim', i + 1, '/', batches.length, batch.length)
}
await b.close()
const passed = dims.filter((x) => x.pass).length
const report = { at: new Date().toISOString(), total: dims.length, passed, ratio: Number((passed / dims.length).toFixed(4)), dimensions: dims }
fs.mkdirSync(HB + '/sut', { recursive: true })
fs.writeFileSync(HB + '/sut/hive108_persona_official.json', JSON.stringify(report, null, 2))
console.log(JSON.stringify({ passed, total: dims.length, ratio: report.ratio, dims: dims.map((x) => x.dimension + ':' + (x.pass ? 'PASS' : 'FAIL') + ' max' + x.maxDiff) }))
