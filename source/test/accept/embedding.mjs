#!/usr/bin/env node
/**
 * 向量召回验收（E 系列）：口径②（可选依赖 + 能力探测）、确定性、模型钉扎、脱敏嵌入、语义补充召回。
 *
 * 用法：node test/accept/embedding.mjs [--model-dir <dir>] [--runtime <dir>] [--json]
 * 退出码：0 = 无 fail；1 = 有 fail。**skip 不算通过**，单独计数。
 *
 * 依赖（可选）：onnxruntime-node + models/bge-small-zh-onnx。
 * 默认路径指向仓库外的 backup/（旧实现留下的资产），可用参数或环境变量覆盖。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMind } from '../../lib/api.js'
import { createOnnxEmbedder, cosine, encode as bertEncode, basicTokenize, resolveModel } from '../../lib/sem/embedding.js'
import { createSemanticStore } from '../../lib/sem/store.js'
import { openAndMigrate, closeDatabase } from '../../lib/db/db.js'
import { getKek, getDigestKey } from '../../lib/crypto/keys.js'
import { layout, ensureLayout } from '../../lib/sys/paths.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i >= 0 ? process.argv[i + 1] : d
}
const asJson = process.argv.includes('--json')

const MODEL_DIR = arg('--model-dir', process.env.DSH_MIND_MODEL_DIR ?? 'E:/WorkSpace/PersonalMemory/backup/models/bge-small-zh-onnx')
const RUNTIME_DIR = arg('--runtime', process.env.DSH_MIND_ONNX_RUNTIME ?? 'E:/WorkSpace/PersonalMemory/backup/node_modules/onnxruntime-node')

const rows = []
async function check(id, name, fn) {
  try {
    const out = await fn()
    if (out && typeof out === 'object' && out.skip) rows.push({ id, name, status: 'skip', detail: out.skip })
    else rows.push({ id, name, status: 'pass', detail: String(out ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (a, b, m) => {
  if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`)
}

function makeEnv(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'emb-'))
  const dataDir = path.join(root, 'data')
  const keystore = path.join(root, 'keys')
  const mind = createMind({
    dataDir,
    keystore,
    tz: 'Asia/Hong_Kong',
    embedding: opts.embedding ?? { enabled: true, modelDir: MODEL_DIR, runtimePath: RUNTIME_DIR },
  })
  return {
    root,
    dataDir,
    keystore,
    mind,
    cleanup() {
      try {
        mind.close()
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

// ── E1 无运行时 → 如实降级，不假装 ─────────────────────────────
await check('E1', '无 onnxruntime → 提供者不可用，语义召回如实失败，词法召回仍可用', async () => {
  const env = makeEnv({ embedding: { enabled: true, modelDir: MODEL_DIR, runtimePath: path.join(os.tmpdir(), 'no-such-ort') } })
  await env.mind.memory.remember({ text: '我家猫叫豆豆', gist: '猫叫豆豆', salience: 0.9, sensitivity: 'normal' })
  const st = await env.mind.embedding.init()
  eq(st.data.available, false, '应不可用')
  assert(String(st.data.reason).length > 0, '必须给出不可用原因')
  const sem = await env.mind.memory.recallSemantic({ query: '宠物名字' })
  eq(sem.ok, false, '语义召回应如实失败')
  eq(sem.error.code, 'MODEL_UNAVAILABLE', '错误码')
  const lex = env.mind.memory.recall({ query: '豆豆' })
  eq(lex.ok, true, '词法召回不受影响')
  const cov = env.mind.embedding.coverage()
  eq(cov.data.withVectors, 0, '不应有向量')
  env.cleanup()
  return `provider=unavailable（${st.data.reason}）；recallSemantic→MODEL_UNAVAILABLE；词法召回正常；覆盖 0`
})

// 之后各项需要模型+运行时
const probe = await createOnnxEmbedder({ modelDir: MODEL_DIR, runtimePath: RUNTIME_DIR })
const usable = probe.available
await probe.close?.()

await check('E2', '有运行时+本地模型 → 512 维 / CLS / 查询前缀 / sha256 钉扎', async () => {
  if (!usable) return { skip: `缺少模型或运行时（model=${MODEL_DIR}）` }
  const env = makeEnv()
  const st = await env.mind.embedding.init()
  eq(st.data.available, true, '应可用')
  eq(st.data.dim, 512, '维度')
  eq(st.data.pooling, 'cls', '池化方式（不是 mean）')
  assert(String(st.data.queryPrefix).includes('检索'), 'query 指令前缀应就位')
  assert(/^[0-9a-f]{64}$/.test(String(st.data.modelSha256)), 'sha256 应为 64 位十六进制')
  env.cleanup()
  return `dim=512 / pooling=cls / sha256=${String(st.data.modelSha256).slice(0, 12)}… / prefix 就位`
})

await check('E3', '确定性：同文本逐字节相同；批内与单独一致；L2 归一', async () => {
  if (!usable) return { skip: '缺少模型或运行时' }
  const emb = await createOnnxEmbedder({ modelDir: MODEL_DIR, runtimePath: RUNTIME_DIR })
  const docs = ['我家猫叫豆豆，是一只三花猫', '用户住在杭州，工作在西湖区', '周五要交季度报告']
  const batch = await emb.embed(docs, { kind: 'doc' })
  const single = await emb.embed([docs[0]], { kind: 'doc' })
  eq(JSON.stringify(batch[0]), JSON.stringify(single[0]), '批内与单独必须逐字节相同（padding 不得影响结果）')
  const again = await emb.embed([docs[0]], { kind: 'doc' })
  eq(JSON.stringify(again[0]), JSON.stringify(single[0]), '重复计算必须一致')
  const norm = Math.sqrt(single[0].reduce((s, x) => s + x * x, 0))
  assert(Math.abs(norm - 1) < 1e-6, `应 L2 归一，实际 ${norm}`)
  await emb.close()
  return `逐字节相同；norm=1.000000；512 维`
})

await check('E4', '语义补充召回：字面不重合也能找到（词法找不到）', async () => {
  if (!usable) return { skip: '缺少模型或运行时' }
  const env = makeEnv()
  env.mind.memory.remember({ text: '豆豆是我养的三花猫，毛色很漂亮', gist: '豆豆是三花猫', salience: 0.9, sensitivity: 'normal' })
  env.mind.memory.remember({ text: '这周末要去超市买菜', gist: '周末买菜', salience: 0.9, sensitivity: 'normal' })
  const bf = await env.mind.embedding.backfill()
  assert(bf.data.ok, `backfill 应成功：${JSON.stringify(bf.data)}`)
  eq(bf.data.withVectors, 2, '两条都应有向量')

  const q = '宠物叫什么名字'
  const lexOnly = env.mind.memory.recall({ query: q })
  const semRes = await env.mind.memory.recallSemantic({ query: q })
  eq(semRes.ok, true, '语义召回应成功')
  const semHits = (semRes.data.hits ?? []).map((h) => h.gist)
  assert(semHits.includes('豆豆是三花猫'), `语义召回应命中豆豆，实际 ${JSON.stringify(semHits)}`)
  assert((lexOnly.data.hits ?? []).length === 0, `词法召回本应为空（证明是语义补上的），实际 ${JSON.stringify(lexOnly.data.hits.map((h) => h.gist))}`)
  eq(semRes.data.trace.sem.enabled, true, 'trace.sem.enabled 应为 true')
  env.cleanup()
  return `词法 0 命中 → 语义命中「豆豆是三花猫」（trace.sem.enabled=true）`
})

await check('E5', '模型钉扎：向量行记录 model@sha256 前缀', async () => {
  if (!usable) return { skip: '缺少模型或运行时' }
  const env = makeEnv()
  env.mind.memory.remember({ text: '钉扎测试用记忆', gist: '钉扎', salience: 0.9, sensitivity: 'normal' })
  await env.mind.embedding.backfill()
  const row = env.mind.db.prepare('SELECT model, dim FROM memory_vectors LIMIT 1').get()
  assert(row, '应有向量行')
  eq(row.dim, 512, '维度')
  assert(/^bge-small-zh-v1\.5@[0-9a-f]{12}$/.test(row.model), `model 应形如 bge-small-zh-v1.5@<sha12>，实际 ${row.model}`)
  env.cleanup()
  return `model=${row.model}`
})

await check('E6', '嵌入前脱敏：手机号不进向量输入', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'emb6-'))
  const L = ensureLayout(path.join(root, 'data'))
  const db = openAndMigrate({ file: L.db })
  const kek = getKek({ ksDir: path.join(root, 'keys') })
  const digestKey = getDigestKey({ ksDir: path.join(root, 'keys') })
  const captured = []
  const fake = {
    available: true,
    modelId: 'fake-embedder',
    modelSha256: 'f'.repeat(64),
    dim: 8,
    embedOne: async (text) => {
      captured.push(text)
      return new Array(8).fill(0).map((_, i) => (i === 0 ? 1 : 0))
    },
  }
  const store = createSemanticStore({ dataDir: path.join(root, 'data'), db, kek, digestKey, tz: 'UTC', getEmbedder: () => fake })
  const r = store.encode({ text: '我的手机是 13800138000，别告诉别人', gist: '手机号', salience: 0.9, sensitivity: 'normal' })
  assert(r.ok && r.accepted, '记忆应写入')
  const bf = await store.backfill()
  eq(bf.embedded, 1, '应补算一条')
  eq(captured.length, 1, '应捕获一次嵌入调用')
  assert(!captured[0].includes('13800138000'), `嵌入输入不得含原始手机号，实际：${captured[0]}`)
  assert(captured[0].includes('[电话]'), `应已脱敏为 [电话]：${captured[0]}`)
  closeDatabase(db)
  fs.rmSync(root, { recursive: true, force: true })
  return `嵌入输入=「${captured[0].slice(0, 30)}…」（手机号已替换为 [电话]）`
})

await check('E7', '覆盖率与 backfill 幂等', async () => {
  if (!usable) return { skip: '缺少模型或运行时' }
  const env = makeEnv()
  for (let i = 0; i < 3; i++) {
    env.mind.memory.remember({ text: `第 ${i} 条覆盖率测试`, gist: `覆盖${i}`, salience: 0.9, sensitivity: 'normal' })
  }
  const before = env.mind.embedding.coverage().data
  eq(before.withVectors, 0, '初始无向量')
  eq(before.missing, 3, '缺失 3')
  const b1 = await env.mind.embedding.backfill()
  eq(b1.data.withVectors, 3, '补算后 3 条都有')
  const b2 = await env.mind.embedding.backfill()
  eq(b2.data.embedded, 0, '再次补算应为 0（幂等）')
  env.cleanup()
  return `0→3；重复 backfill 新增 0`
})

const summary = {
  total: rows.length,
  pass: rows.filter((r) => r.status === 'pass').length,
  skip: rows.filter((r) => r.status === 'skip').length,
  fail: rows.filter((r) => r.status === 'fail').length,
}

if (asJson) {
  console.log(JSON.stringify({ modelDir: MODEL_DIR, runtime: RUNTIME_DIR, summary, rows }, null, 2))
} else {
  console.log('# 向量召回验收')
  console.log('')
  console.log(`模型：${MODEL_DIR}`)
  console.log(`运行时：${RUNTIME_DIR}`)
  console.log('')
  console.log('| 项 | 内容 | 结果 | 说明 |')
  console.log('|---|---|---|---|')
  for (const r of rows) {
    const icon = r.status === 'pass' ? '✅ pass' : r.status === 'skip' ? '… skip' : '❌ fail'
    console.log(`| ${r.id} | ${r.name} | ${icon} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
  }
  console.log('')
  console.log(`合计 ${summary.total} 项：pass ${summary.pass} / skip ${summary.skip} / fail ${summary.fail}`)
}

const outFile = path.join(here, 'out', 'embedding.json')
try {
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, JSON.stringify({ summary, rows }, null, 2))
} catch {
  /* ignore */
}
process.exit(summary.fail > 0 ? 1 : 0)
