#!/usr/bin/env node
/**
 * 附录 G：golden 评测集（判据 #5/#6 的可复现基座）。
 *
 * 做什么：固定语料 + 固定时间点 → 跑装配与召回 → 把「与实现无关的部分」抽成结构
 *        （不含 id、不含真实时钟），与 `expected.json` 逐字段比对。
 * 为什么：装配必须可复现（§6.8）、评分必须可重放（§4.3）；否则任何改动都无法判断
 *        「是改好了还是改坏了」。
 *
 * 用法：
 *   node test/accept/golden.mjs            # 校验（不一致 → 退出码 1）
 *   node test/accept/golden.mjs --update   # 重新生成 expected.json（须人工确认变化是有意的）
 *
 * 诚实边界：这里比对的是**本实现自己的基线**，不是外部基准集（LoCoMo 等）。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMind } from '../../lib/api.js'
import { assemble } from '../../lib/persona/assemble.js'
import { sha256Hex } from '../../lib/util/hash.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixtures = path.join(here, '..', 'fixtures', 'golden')
const corpusPath = path.join(fixtures, 'corpus.json')
const expectedPath = path.join(fixtures, 'expected.json')
const update = process.argv.includes('--update')

const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'))
const now = corpus.nowMs

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'golden-'))
const dataDir = path.join(tmp, 'data')
const keystore = path.join(tmp, 'keys')

const mind = createMind({ dataDir, keystore, tz: 'Asia/Hong_Kong' })

// 1) 灌入固定语料（固定 nowMs，保证 created_at 可复现）
const ids = []
for (const m of corpus.memories) {
  const r = mind.memory.remember({ ...m, nowMs: now })
  if (!r.ok || r.data?.quarantined) throw new Error(`语料写入失败：${m.gist} → ${JSON.stringify(r.data ?? r.error)}`)
  ids.push(r.data.id)
}
mind.close()

// 2) 重新以只读方式打开，跑召回与装配
const mind2 = createMind({ dataDir, keystore, tz: 'Asia/Hong_Kong', readOnly: true })

const recalls = corpus.queries.map((q) => {
  const r = mind2.memory.recall({ query: q, k: corpus.k, nowMs: now })
  return {
    query: q,
    hits: (r.data.hits ?? []).map((h) => ({
      gist: h.gist,
      C: Number(h.C.toFixed(4)),
      A: Number(h.A.toFixed(4)),
      I: Number(h.I.toFixed(4)),
      P: Number(h.P.toFixed(4)),
    })),
    trace: {
      gate: r.data.trace.gate,
      candidates: r.data.trace.candidates,
      eligible: r.data.trace.eligible,
      quota: r.data.trace.quota,
      injectedChars: r.data.trace.injectedChars,
      maxC: r.data.trace.maxC,
      reasons: (r.data.trace.rejects ?? []).map((x) => x.reason).sort(),
    },
    injectedHash: sha256Hex(r.data.injected ?? '').slice(0, 16),
  }
})

// 3) 装配（同输入两次必须同哈希）
const memPack = recalls.map((r) => r.query).join(' ')
const asmInput = {
  identity: corpus.identity,
  state: '阶段：trust',
  memory: { text: '【你记得的事】\n- 豆豆爱吃冻干' },
  task: '陪聊',
  overview: '最近在收拾房间',
  preferences: '喜欢短句',
}
const a1 = assemble(asmInput)
const a2 = assemble(asmInput)
const assembly = {
  stable: a1.hashes.body === a2.hashes.body,
  used: a1.used,
  budget: a1.budget,
  sections: a1.sections.map((s) => `${s.key}:${s.priority}:${s.chars}`),
  dropped: a1.dropped.map((d) => d.key),
  prefixHash: a1.hashes.prefix.slice(0, 16),
  tailHash: a1.hashes.tail.slice(0, 16),
  bodyHash: a1.hashes.body.slice(0, 16),
  prefixHasConstitution: a1.prefix.includes('你是「她」'),
  tailHasMemory: a1.tail.includes('你记得的事'),
}
void memPack
mind2.close()
fs.rmSync(tmp, { recursive: true, force: true })

const actual = {
  format: 'dsh-mind-golden-expected',
  version: 1,
  nowMs: now,
  corpusDigest: sha256Hex(JSON.stringify(corpus.memories)).slice(0, 16),
  recallCount: recalls.length,
  recalls,
  assembly,
}

// 4) 比对 / 更新
if (update) {
  fs.writeFileSync(expectedPath, JSON.stringify(actual, null, 2) + '\n')
  console.log(`已更新基线：${path.relative(process.cwd(), expectedPath)}`)
  process.exit(0)
}

if (!fs.existsSync(expectedPath)) {
  console.log('缺少基线文件，请先运行：node test/accept/golden.mjs --update')
  process.exit(2)
}
const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'))

const diffs = []
function diff(pathStr, a, b) {
  const ja = JSON.stringify(a)
  const jb = JSON.stringify(b)
  if (ja !== jb) diffs.push({ path: pathStr, expected: jb, actual: ja })
}
diff('corpusDigest', expected.corpusDigest, actual.corpusDigest)
diff('recallCount', expected.recallCount, actual.recallCount)
for (let i = 0; i < Math.max(expected.recalls.length, actual.recalls.length); i++) {
  const e = expected.recalls[i]
  const a = actual.recalls[i]
  if (!e || !a) {
    diff(`recalls[${i}]`, e, a)
    continue
  }
  diff(`recalls[${i}].query`, e.query, a.query)
  diff(`recalls[${i}].hits`, e.hits, a.hits)
  diff(`recalls[${i}].trace`, e.trace, a.trace)
  diff(`recalls[${i}].injectedHash`, e.injectedHash, a.injectedHash)
}
diff('assembly', expected.assembly, actual.assembly)

if (diffs.length === 0) {
  console.log('# golden 基线校验')
  console.log('')
  console.log(`✅ 一致（${actual.recallCount} 条查询，装配 ${actual.assembly.used}/${actual.assembly.budget} 字符）`)
  console.log(`   prefix=${actual.assembly.prefixHash} tail=${actual.assembly.tailHash} body=${actual.assembly.bodyHash}`)
  process.exit(0)
}

console.log('# golden 基线与当前实现不一致')
console.log('')
for (const d of diffs.slice(0, 20)) {
  console.log(`- ${d.path}`)
  console.log(`    期望: ${String(d.expected).slice(0, 200)}`)
  console.log(`    实际: ${String(d.actual).slice(0, 200)}`)
}
console.log('')
console.log(`合计 ${diffs.length} 处差异。确认是有意改动后再运行 --update。`)
process.exit(1)
