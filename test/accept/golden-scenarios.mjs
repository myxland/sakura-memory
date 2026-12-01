#!/usr/bin/env node
/**
 * 附录 G：15 个 golden 场景（逐字节比对）+ recall@k A/B 口径。
 *
 * 用法：
 *   node test/accept/golden-scenarios.mjs            # 校验（不一致 → 退出码 1）
 *   node test/accept/golden-scenarios.mjs --update   # 重新生成期望包（须人工确认变化是有意的）
 *   node test/accept/golden-scenarios.mjs --ab       # 额外跑 recall@k 的 A/B（需要向量模型，缺则 skip）
 *
 * 判据（附录 G）：
 * - 每场景给输入与**期望装配包**，逐字节比对（对前缀/尾部/整体三个哈希）；
 * - 「换过模型」场景必须与基线场景**完全一致**（人格不随模型漂移）；
 * - 「换过窗口 / 紧预算」必须体现裁剪（段集合与预算相符）；
 * - recall@k 必须**分开报告**，不得与内部题集合成一个分数。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assemble } from '../../lib/persona/assemble.js'
import { createMind } from '../../lib/api.js'
import { sha256Hex } from '../../lib/util/hash.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixtures = path.join(here, '..', 'fixtures', 'golden')
const specPath = path.join(fixtures, 'scenarios.json')
const expectedPath = path.join(fixtures, 'scenarios-expected.json')
const update = process.argv.includes('--update')
const doAB = process.argv.includes('--ab')

const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'))

/** 跑一个场景，抽成「与实现无关」的可比对结构（不含时间戳/id） */
function runScenario(sc) {
  const input = { ...sc.input }
  // budget 缺省用默认
  if (input.budget === undefined) input.budget = spec.defaults.budget
  const out = assemble(input)
  return {
    used: out.used,
    budget: out.budget,
    remaining: out.remaining,
    sections: out.sections.map((s) => `${s.key}:${s.priority}:${s.chars}`),
    dropped: out.dropped.map((d) => d.key),
    prefixHash: out.hashes.prefix,
    tailHash: out.hashes.tail,
    bodyHash: out.hashes.body,
    prefixChars: [...out.prefix].length,
    tailChars: [...out.tail].length,
  }
}

const actual = spec.scenarios.map((sc) => ({ id: sc.id, name: sc.name, sameAs: sc.sameAs ?? null, ...runScenario(sc) }))

/** recall@k A/B：同一语料、同一批查询，分别用「仅词法」与「+向量」 */
async function recallAB() {
  const MODEL_DIR = process.env.DSH_MIND_MODEL_DIR ?? 'E:/WorkSpace/PersonalMemory/backup/models/bge-small-zh-onnx'
  const RUNTIME_DIR = process.env.DSH_MIND_ONNX_RUNTIME ?? 'E:/WorkSpace/PersonalMemory/backup/node_modules/onnxruntime-node'
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gab-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), embedding: { enabled: true, modelDir: MODEL_DIR, runtimePath: RUNTIME_DIR } })
  const docs = [
    ['豆豆是我养的三花猫，喜欢晒太阳', '豆豆是三花猫'],
    ['用户住在杭州，工作在西湖区', '住杭州'],
    ['周五要交季度报告，还差两页', '周五交报告'],
    ['她不喜欢被追问细节，问多了会烦', '讨厌被追问'],
    ['周末想去山里走走，最好没人', '想去山里'],
  ]
  for (const [text, gist] of docs) mind.memory.remember({ text, gist, salience: 0.9, sensitivity: 'normal' })
  const st = await mind.embedding.init()
  const queries = [
    { q: '宠物叫什么名字', gold: '豆豆是三花猫' },
    { q: '我住哪个城市', gold: '住杭州' },
    { q: '有什么要交的东西', gold: '周五交报告' },
    { q: '怎样会让她不高兴', gold: '讨厌被追问' },
  ]
  const lexHits = []
  const semHits = []
  let semAvailable = st.data.available
  if (semAvailable) await mind.embedding.backfill()
  for (const item of queries) {
    const a = mind.memory.recall({ query: item.q, k: 5 })
    lexHits.push((a.data.hits ?? []).some((h) => h.gist === item.gold))
    if (semAvailable) {
      const b = await mind.memory.recallSemantic({ query: item.q, k: 5 })
      semHits.push(b.ok ? (b.data.hits ?? []).some((h) => h.gist === item.gold) : false)
    }
  }
  const mean = (arr) => (arr.length ? arr.filter(Boolean).length / arr.length : null)
  const result = {
    k: 5,
    queries: queries.length,
    corpus: docs.length,
    lexicalRecall: mean(lexHits),
    semanticReady: semAvailable,
    semanticRecall: semAvailable ? mean(semHits) : null,
    note: semAvailable
      ? '同一语料同一查询集，分别报告（不得合成一个分数）'
      : `向量不可用（${st.data.reason}），只报告词法口径`,
  }
  mind.close()
  try {
    fs.rmSync(root, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
  return result
}

const ab = doAB ? await recallAB() : null

// ── 更新 / 比对 ────────────────────────────────────────────────
if (update) {
  fs.writeFileSync(expectedPath, JSON.stringify({ format: 'dsh-mind-golden-scenarios-expected', version: 1, scenarios: actual, recallAB: ab }, null, 2) + '\n')
  console.log(`已更新基线：${path.relative(process.cwd(), expectedPath)}（${actual.length} 个场景）`)
  if (ab) console.log(`recall@${ab.k}：lexical=${ab.lexicalRecall} semantic=${ab.semanticRecall}`)
  process.exit(0)
}

if (!fs.existsSync(expectedPath)) {
  console.log('缺少基线文件，请先运行：node test/accept/golden-scenarios.mjs --update')
  process.exit(2)
}
const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'))

const diffs = []
const diff = (where, a, b) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push({ where, expected: JSON.stringify(a), actual: JSON.stringify(b) })
}
const expById = new Map(expected.scenarios.map((s) => [s.id, s]))
for (const got of actual) {
  const want = expById.get(got.id)
  if (!want) {
    diffs.push({ where: `${got.id}`, expected: '(缺失)', actual: '新增场景' })
    continue
  }
  for (const key of ['used', 'budget', 'sections', 'dropped', 'prefixHash', 'tailHash', 'bodyHash']) {
    diff(`${got.id}.${key}`, want[key], got[key])
  }
  // 「换过模型」必须与基线场景逐字节一致
  if (got.sameAs) {
    const base = actual.find((s) => s.id === got.sameAs)
    if (!base) diffs.push({ where: `${got.id}.sameAs`, expected: `基线 ${got.sameAs} 存在`, actual: '找不到基线' })
    else {
      diff(`${got.id}.bodyHash==${got.sameAs}`, base.bodyHash, got.bodyHash)
      diff(`${got.id}.prefixHash==${got.sameAs}`, base.prefixHash, got.prefixHash)
    }
  }
}

const summary = {
  total: actual.length,
  ok: actual.length - new Set(diffs.map((d) => d.where.split('.')[0])).size,
  failed: new Set(diffs.map((d) => d.where.split('.')[0])).size,
}

console.log('# 附录 G · 15 个 golden 场景（逐字节比对）')
console.log('')
console.log('| 场景 | 名称 | 预算/用量 | 段数 | 裁剪 | bodyHash | 结果 |')
console.log('|---|---|---|---|---|---|---|')
for (const s of actual) {
  const want = expById.get(s.id)
  const bad = diffs.filter((d) => d.where.startsWith(s.id))
  const result = bad.length === 0 ? '✅ pass' : '❌ diff'
  console.log(`| ${s.id} | ${s.name} | ${s.used}/${s.budget} | ${s.sections.length} | ${s.dropped.length ? s.dropped.join(',') : '-'} | ${String(s.bodyHash).slice(0, 10)} | ${result} |`)
}
console.log('')
console.log(`合计 ${summary.total} 个场景：一致 ${summary.ok} / 有差异 ${summary.failed}`)
if (diffs.length > 0) {
  console.log('')
  console.log('差异明细（前 15 条）：')
  for (const d of diffs.slice(0, 15)) {
    console.log(`- ${d.where}`)
    console.log(`    期望: ${d.expected.slice(0, 160)}`)
    console.log(`    实际: ${d.actual.slice(0, 160)}`)
  }
}

if (ab) {
  console.log('')
  console.log(`recall@${ab.k}（同一语料 ${ab.corpus} 条 / ${ab.queries} 个查询，分开报告）：`)
  console.log(`- 仅词法：${ab.lexicalRecall}`)
  console.log(`- 词法+向量：${ab.semanticReady ? ab.semanticRecall : '（向量不可用，跳过）'}`)
  console.log(`注：${ab.note}`)
}

const outFile = path.join(here, 'out', 'golden-scenarios.json')
try {
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, JSON.stringify({ summary, diffs, ab }, null, 2))
} catch {
  /* ignore */
}
process.exit(diffs.length > 0 ? 1 : 0)
