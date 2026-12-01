#!/usr/bin/env node
/** A1 B+：短等写入；超时 recording；worker 落库后可召回。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('ENC-1 超时返回 recording', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'enc-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = await mind.memory.rememberAsync({ text: 'B+ 异步编码测试内容：她应该记住这句话。' }, { timeoutMs: 10 })
    assert(r.ok && r.state === 'recording' && r.jobId, JSON.stringify(r))
  } finally { mind.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

await check('ENC-2 worker 处理后落库可召回', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'enc-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = await mind.memory.rememberAsync({ text: 'B+ worker 落库测试内容：这句必须能召回。' }, { timeoutMs: 10 })
    assert(r.ok && r.state === 'recording', JSON.stringify(r))
    const d = await mind.memory.drainEncodeJobs({ limit: 10 })
    assert(d.ok && d.ran >= 1, JSON.stringify(d))
    const rec = mind.memory.recall({ query: 'worker 落库', k: 5 })
    assert(rec.ok && (rec.data?.hits ?? []).some((h) => String(h.gist ?? h.text ?? '').includes('worker')), JSON.stringify(rec.data))
  } finally { mind.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
