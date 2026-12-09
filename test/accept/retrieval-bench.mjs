#!/usr/bin/env node
/** P2-04：最小 recall@5 / MRR 评测；无向量时 β=0。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { runRetrievalBench } from '../../lib/eval/retrieval-bench.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
const ids = {}
try {
  for (const [key, text] of [['rain', '今天下雨了，记得带伞'], ['tea', '她喜欢喝乌龙茶'], ['book', '上次说的书还没聊完']]) {
    const r = m.memory.remember({ text, gist: key, salience: 0.9, sensitivity: 'normal' })
    assert(r.ok, JSON.stringify(r))
    ids[key] = r.data?.id ?? r.data?.data?.id
  }
  const report = runRetrievalBench(m, { cases: [{ query: '下雨', expected: [ids.rain] }, { query: '乌龙茶', expected: [ids.tea, ids.book] }], k: 5 })
  assert(report.cases === 2 && report.recallAtK >= 0.5, JSON.stringify(report))
  assert(report.betaZero === true || report.vectorEnabled === true, JSON.stringify({ betaZero: report.betaZero, vectorEnabled: report.vectorEnabled }))
  assert(report.rows[0].recall === 1, JSON.stringify(report.rows[0]))
  pass += 1; console.log('- ✅ BENCH-1 recall@5/MRR/β=0')
} catch (e) { fail += 1; console.log('- ❌ BENCH-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
