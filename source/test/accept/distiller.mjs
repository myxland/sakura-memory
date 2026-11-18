#!/usr/bin/env node
/**
 * B2 蒸馏器的验收（DS 系列）。
 *
 * 背景：§8.4 的 B2 是「模型蒸馏」。插件本身不带模型客户端，所以这里只定义**协议**：
 *   POST <distillerUrl>  {text}  →  {seeds:[{text,position,kind}], candidates:[{text,quote}]}
 * 端点由部署方配置（env `DSH_MIND_DISTILL_URL` / 调用参数）。没配置时仍诚实报 `model_unavailable`。
 *
 * 用法：node test/accept/distiller.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { openAndMigrate } from '../../lib/db/db.js'
import { runImport, httpDistiller } from '../../lib/port/import.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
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

/** 起一个可编程的蒸馏桩 */
function startStub(handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const raw = Buffer.concat(chunks).toString('utf8')
    let body = null
    try {
      body = JSON.parse(raw)
    } catch {
      body = null
    }
    const out = await handler({ body, raw })
    res.statusCode = out.status ?? 200
    res.setHeader('content-type', 'application/json')
    res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body ?? {}))
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

function freshEnv(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ds-${label}-`))
  const db = openAndMigrate({ file: path.join(root, 'mind.db') })
  return {
    root,
    db,
    cleanup() {
      try {
        db.close?.()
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

await check('DS-1', '没有配置端点时 httpDistiller 返回 null（不假装有模型）', async () => {
  eq(httpDistiller({}), null, '无 url 应为 null')
  eq(httpDistiller({ url: '   ' }), null, '空白 url 应为 null')
  const d = httpDistiller({ url: 'http://127.0.0.1:1/x' })
  eq(typeof d, 'function', '有 url 应返回函数')
  return '无 url → null；有 url → 函数'
})

let stub = null
let url = null
await check('DS-2', '桩端点可用：按协议 POST {text} 并返回 seeds', async () => {
  stub = await startStub(({ body }) => ({
    body: {
      seeds: [{ text: `蒸馏:${String(body?.text ?? '').slice(0, 6)}`, position: 1, kind: '蒸馏' }],
      candidates: [{ text: '蒸馏出的判断', quote: '原话' }],
    },
  }))
  url = `http://127.0.0.1:${stub.port}/distill`
  const d = httpDistiller({ url })
  const out = await d({ text: '一些聊天记录' })
  assert(Array.isArray(out.seeds) && out.seeds.length === 1, '应拿到 1 条种子')
  eq(out.candidates.length, 1, '应拿到 1 条候选')
  return `桩返回 ${out.seeds.length} 种子 / ${out.candidates.length} 候选`
})

await check('DS-3', 'runImport(B2) 用配置的端点导入成功', async () => {
  const env = freshEnv('b2ok')
  const r = await runImport({
    dataDir: env.root,
    db: env.db,
    mode: 'B2',
    text: '她说「诶嘿嘿」。',
    acknowledgeExternal: true,
    distillerUrl: url,
  })
  eq(r.ok, true, `应成功：${JSON.stringify(r).slice(0, 160)}`)
  assert(r.report.seeds.length >= 1, '应有种子')
  env.cleanup()
  return `导入 ${r.report.seeds.length} 条种子`
})

await check('DS-4', '端点 500 → 明确报 distiller_failed（不是假装成功）', async () => {
  const bad = await startStub(() => ({ status: 500, body: { error: 'boom' } }))
  const env = freshEnv('b2fail')
  const r = await runImport({
    dataDir: env.root,
    db: env.db,
    mode: 'B2',
    text: 'x',
    acknowledgeExternal: true,
    distillerUrl: `http://127.0.0.1:${bad.port}/distill`,
  })
  eq(r.ok, false, '应失败')
  assert(String(r.reason).startsWith('distiller_failed'), `原因应是 distiller_failed：${r.reason}`)
  env.cleanup()
  await new Promise((res) => bad.server.close(res))
  return r.reason
})

await check('DS-5', '端点返回格式不对 → distiller_failed', async () => {
  const weird = await startStub(() => ({ body: { notSeeds: [] } }))
  const env = freshEnv('b2fmt')
  const r = await runImport({
    dataDir: env.root,
    db: env.db,
    mode: 'B2',
    text: 'x',
    acknowledgeExternal: true,
    distillerUrl: `http://127.0.0.1:${weird.port}/distill`,
  })
  eq(r.ok, false, '应失败')
  assert(String(r.reason).includes('seeds'), `原因应说明缺 seeds：${r.reason}`)
  env.cleanup()
  await new Promise((res) => weird.server.close(res))
  return '格式不对被拒'
})

await check('DS-6', '未配置端点时 B2 仍报 model_unavailable', async () => {
  const env = freshEnv('b2none')
  const r = await runImport({ dataDir: env.root, db: env.db, mode: 'B2', text: 'x', acknowledgeExternal: true })
  eq(r.ok, false, '应失败')
  eq(r.reason, 'model_unavailable', '原因应是 model_unavailable')
  env.cleanup()
  return 'model_unavailable'
})

await check('DS-7', '环境变量 DSH_MIND_DISTILL_URL 走通（api 层）', async () => {
  const { createMind } = await import('../../lib/api.js')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-env-'))
  const prev = process.env.DSH_MIND_DISTILL_URL
  process.env.DSH_MIND_DISTILL_URL = url
  try {
    const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k') })
    const r = await mind.memory.import({ mode: 'B2', text: '她说「诶嘿嘿」。', acknowledgeExternal: true })
    eq(r.ok, true, `应成功：${JSON.stringify(r).slice(0, 160)}`)
    assert((r.data?.seeds ?? []).length >= 1, '应有种子')
    mind.close?.()
  } finally {
    if (prev === undefined) delete process.env.DSH_MIND_DISTILL_URL
    else process.env.DSH_MIND_DISTILL_URL = prev
    fs.rmSync(root, { recursive: true, force: true })
  }
  return 'env 端点生效'
})

if (stub) await new Promise((res) => stub.server.close(res))

const failed = rows.filter((r) => r.status === 'fail')
console.log('# B2 蒸馏器验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
console.log('')
console.log('协议：POST <url> {text} → {seeds:[{text,position,kind}], candidates:[{text,quote}]}')
process.exit(failed.length > 0 ? 1 : 0)
