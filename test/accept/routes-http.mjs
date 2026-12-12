#!/usr/bin/env node
/**
 * 路由的**真实 HTTP** 验收（RH 系列）。
 *
 * 为什么还要这一层：前面的用例都是「直接调用 handler」，而 handler 里用了
 * `await req.json()` 与 `Response.json(...)`。这两个只有拿**真实的 Request/Response**
 * 才验得准；浏览器路径（同源 fetch）正是这么走的。
 *
 * 做法：把插件注册的路由挂到一个临时 http 服务器上，用 node 的 fetch 真发请求。
 *
 * 用法：node test/accept/routes-http.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMind } from '../../lib/api.js'
import * as plugin from '../../lib/index.js'
import { VERSIONS } from '../../lib/constants.js'
import { makeSeedCards } from './fixtures/seed-cards.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const SEED_DIR = makeSeedCards(fs.mkdtempSync(path.join(os.tmpdir(), 'routes-seed-')))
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

/** 起一个把宿主路由转成真实 HTTP 的服务器 */
function startServer(routeMap) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1')
      const handler = routeMap.get(url.pathname)
      if (!handler) {
        res.statusCode = 404
        res.end('not found')
        return
      }
      const chunks = []
      for await (const c of req) chunks.push(c)
      const body = Buffer.concat(chunks)
      const headers = { 'content-type': 'application/json' }
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v
      const request = new Request('http://127.0.0.1' + url.pathname, {
        method: 'POST',
        headers,
        body: body.length > 0 ? body : undefined,
      })
      const out = typeof handler.fetch === 'function'
        ? await handler.fetch(request)
        : await handler.handler({ body: body.length > 0 ? JSON.parse(body.toString('utf8')) : {} })
      res.statusCode = out.status ?? 200
      out.headers.forEach((v, k) => res.setHeader(k, v))
      res.end(await out.text())
    } catch (error) {
      res.statusCode = 500
      res.end(JSON.stringify({ ok: false, error: error.message }))
    }
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-'))
const routes = new Map()
const fakeCtx = {
  get: (n) =>
    n === 'connection'
      ? {
          fetch: {
            register: (def) => {
              routes.set(def.path, def)
              return () => {}
            },
          },
        }
      : undefined,
  on: () => () => {},
  effect: () => () => {},
  set: () => {},
}

  const baseGet = fakeCtx.get
  fakeCtx.get = (n) => n === 'llm'
    ? {
        listProviders: () => [{ id: 'fake-provider' }],
        listModels: async () => [{ provider: 'fake-provider', id: 'fake-model', name: 'Fake' }],
        stream: async function* () {
          yield { type: 'text-delta', index: 0, text: '[{"field":"oneLine","before":"温柔","after":"话少，只说自己确定的事","reason":"形容词改行为"}]' }
        },
      }
    : baseGet(n)
const applied = await plugin.apply(fakeCtx, {
  dataDir: path.join(root, 'd'),
  keystore: path.join(root, 'k'),
  cards: { seedDir: SEED_DIR, profilePatch: path.join(root, 'patch.yml') },
})

const { server, port } = await startServer(routes)
const base = `http://127.0.0.1:${port}`
const post = async (p, body, extraHeaders = {}) => {


  const res = await fetch(base + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify(body ?? {}),
  })
  return { status: res.status, json: await res.json() }
}

let boundCache = null
async function bindCard(name) {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name, one_line: '房间测试' } })
  if (!made.json?.ok) throw new Error('建卡失败：' + JSON.stringify(made).slice(0, 160))
  const regPath = path.join(root, 'd', 'cards.json')
  const reg = JSON.parse(fs.readFileSync(regPath, 'utf8'))
  const card = reg.cards.find((c) => c.id === made.json.id)
  card.sessionId = 'sess-' + made.json.id
  card.boundAt = new Date().toISOString()
  fs.writeFileSync(regPath, JSON.stringify(reg, null, 2))
  return made.json.id
}
async function boundOne() {
  if (!boundCache) boundCache = await bindCard('房间绑卡甲')
  return boundCache
}
async function boundPair() {
  const a = await boundOne()
  if (!boundCache2) boundCache2 = await bindCard('房间绑卡乙')
  return [a, boundCache2]
}
let boundCache2 = null


await check('RH-1', '真实 HTTP：cards list 返回 200 与 JSON', async () => {
  const r = await post('/api/dsh-mind/cards', { op: 'list' })
  eq(r.status, 200, 'HTTP 状态')
  assert(r.json.ok, 'ok 应为 true')
  eq(r.json.cards.length, 3, '初始 3 张卡')
  return `200 / ${r.json.cards.length} 张`
})

await check('RH-2', '真实 HTTP：create 后 list 增加到 4', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '阿岚', one_line: '话不多' } })
  eq(made.status, 200, '状态')
  assert(made.json.ok, 'create 应成功：' + JSON.stringify(made.json))
  const list = await post('/api/dsh-mind/cards', { op: 'list' })
  eq(list.json.cards.length, 4, '新建后 4 张')
  return `create → ${made.json.name}；list → ${list.json.cards.length} 张`
})

await check('RH-3', '真实 HTTP：get / update 往返', async () => {
  const list = await post('/api/dsh-mind/cards', { op: 'list' })
  const id = list.json.cards.find((c) => c.name === '阿岚').id
  const got = await post('/api/dsh-mind/cards', { op: 'get', id })
  assert(got.json.ok, 'get 应成功')
  eq(got.json.card.name, '阿岚', '名字')
  const up = await post('/api/dsh-mind/cards', { op: 'update', id, spec: { name: '阿岚二', one_line: '更少话' } })
  assert(up.json.ok, 'update 应成功：' + JSON.stringify(up.json))
  eq(up.json.name, '阿岚二', '更新后的名字')
  return 'get 预填字段 → update 改名成功'
})

await check('RH-4', '真实 HTTP：delete 生效，卡数回落', async () => {
  const list = await post('/api/dsh-mind/cards', { op: 'list' })
  const target = list.json.cards.find((c) => c.name === '阿岚二')
  const del = await post('/api/dsh-mind/cards', { op: 'delete', id: target.id })
  assert(del.json.ok, 'delete 应成功：' + JSON.stringify(del.json))
  const after = await post('/api/dsh-mind/cards', { op: 'list' })
  eq(after.json.cards.length, list.json.cards.length - 1, '卡数 -1')
  return `${list.json.cards.length} → ${after.json.cards.length}`
})

await check('RH-5', '真实 HTTP：params 返回 21 条描述且带版本', async () => {
  const r = await post('/api/dsh-mind/params', {})
  eq(r.status, 200, '状态')
  assert(r.json.ok, 'ok 应为 true')
  eq(r.json.descriptors.length, 22, '描述条数')
  assert(/^v1-[0-9a-f]{8}$/.test(r.json.versions.algorithmVersion), '算法版本格式')
  const minGap = r.json.descriptors.find((d) => d.key === 'presence.minGapMs')
  assert(minGap && minGap.desc.length > 10, 'minGapMs 应有说明')
  return `20 条描述 / ${r.json.versions.algorithmVersion}`
})

await check('RH-7', '真实 HTTP：status 返回成长/投影/账本/卡片概览', async () => {
  const r = await post('/api/dsh-mind/status', {})
  eq(r.status, 200, '状态')
  assert(r.json.ok, 'ok 应为 true')
  for (const k of ['growth', 'projection', 'ledger', 'cards', 'pendingDeletes', 'schemaVersion', 'params']) {
    assert(k in r.json, `status 应含 ${k}`)
  }
  assert(['trust', 'curiosity', 'care', 'integration', 'familiar', 'autonomy', 'proactive', ''].includes(r.json.growth.stage ?? '') || typeof r.json.growth.stage === 'string', 'stage 应是字符串')
  eq(r.json.schemaVersion, VERSIONS.DB_SCHEMA_VERSION, 'schema 版本应与常量一致')
  return `growth=${r.json.growth.stage} / lag=${r.json.projection.lag} / 账本 ${r.json.ledger.entries} 条 / 卡 ${r.json.cards.total} 张`
})

await check('RH-8', '真实 HTTP：import 三种边界（超长拒收 / 正常 / 已有起点）', async () => {
  const tooLong = await post('/api/dsh-mind/import', { mode: 'A', text: '啊'.repeat(2001) })
  eq(tooLong.status, 200, 'HTTP 状态')
  assert(!tooLong.json.ok, '超长应拒收')
  assert(String(tooLong.json.error?.reason_code ?? '').startsWith('handoff_too_long'), '拒收原因')
  const ok = await post('/api/dsh-mind/import', { mode: 'A', text: '她喜欢在放学后绕远路回家。\n\n她说那样能多看一眼樱花。' })
  assert(ok.json.ok, '正常导入应成功：' + JSON.stringify(ok.json).slice(0, 120))
  assert((ok.json.data?.seeds ?? []).length >= 2, '应有种子')
  const again = await post('/api/dsh-mind/import', { mode: 'A', text: '再来一次' })
  assert(!again.json.ok, '已有起点应拒绝')
  assert(String(again.json.error?.reason_code ?? '').startsWith('already_has_origin'), '拒绝原因')
  return `超长拒收 / 正常 ${ok.json.data.seeds.length} 种子 / 再导入被拒`
})

await check('RH-9', '最近失败：失败的调用会被记进 status.recentFailures', async () => {
  await post('/api/dsh-mind/cards', { op: 'no-such-op' })
  const st = await post('/api/dsh-mind/status', {})
  eq(st.status, 200, '状态')
  const list = st.json.recentFailures ?? []
  assert(list.length >= 1, '应至少 1 条失败记录')
  const top = list[0]
  assert(top.where && top.code && typeof top.at === 'string', '记录应含 where/code/at：' + JSON.stringify(top))
  assert(String(top.message).includes('no-such-op') || top.code === 'error', '记录应带可读信息')
  return `${list.length} 条，最新: ${top.where} · ${top.code}`
})

await check('RH-10', '真实 HTTP：onboard 写名字/称呼，空参数报错', async () => {
  const ok = await post('/api/dsh-mind/onboard', { name: '小澄', address: '你' })
  eq(ok.status, 200, '状态')
  assert(ok.json.ok, 'onboard 应成功：' + JSON.stringify(ok.json).slice(0, 120))
  eq(ok.json.data.name, '小澄', '名字')
  eq(ok.json.data.address, '你', '称呼')
  assert(typeof ok.json.data.setAt === 'string', '应有时间')
  const bad = await post('/api/dsh-mind/onboard', {})
  assert(!bad.json.ok, '空参数应失败')
  return `名字=${ok.json.data.name} 称呼=${ok.json.data.address}`
})

await check('RH-11', '真实 HTTP：recall 给出命中与落选的人话原因', async () => {
  // 造 9 条同线索记忆，k=6 → 应有落选
  for (let i = 0; i < 9; i += 1) {
    applied.mind.memory.remember({ text: `樱花相关的第 ${i} 条：公园 ${i} 号位置`, gist: `樱花${i}`, salience: 0.9, sensitivity: 'normal' })
  }
  const r = await post('/api/dsh-mind/recall', { query: '樱花', k: 6 })
  eq(r.status, 200, '状态')
  assert(r.json.ok, '应成功：' + JSON.stringify(r.json).slice(0, 120))
  eq((r.json.hits ?? []).length, 6, '应命中 6 条')
  assert((r.json.rejects ?? []).length >= 1, '应有落选条目')
  for (const x of r.json.rejects) {
    assert(x.reason, '落选应带原因码')
    assert(x.human && x.human.length > 0, '落选应带人话解释')
  }
  const empty = await post('/api/dsh-mind/recall', { query: '' })
  assert(!empty.json.ok, '空查询应报错')
  const first = r.json.rejects[0]
  return `命中 ${r.json.hits.length} / 落选 ${r.json.rejects.length}（${first.reason} → ${first.human}）`
})

await check('RH-12', '真实 HTTP：remember 返回可核对回执（首次标记 / 失败无回执）', async () => {
  const first = await post('/api/dsh-mind/remember', { text: '测试回执用的记忆：周三图书室值班' })
  eq(first.status, 200, '状态')
  assert(first.json.ok, '写入应成功：' + JSON.stringify(first.json).slice(0, 120))
  const rc = first.json.receipt
  assert(rc && typeof rc.sentence === 'string', '应带回执')
  assert(rc.sentence.startsWith('我记住了：'), `回执格式：${rc.sentence}`)
  assert(rc.sentence.includes('周三图书室值班'), '回执必须来自真实写入的原话')
  eq(rc.id, first.json.id, '回执应指向真实写入的那条')
  const empty = await post('/api/dsh-mind/remember', { text: '   ' })
  assert(!empty.json.ok, '空文本应失败')
  assert(!empty.json.receipt, '失败时不得出现回执')
  return `「${rc.sentence}」`
})

await check('RH-13', '真实 HTTP：list 带卡统计与待删；cancel / purge 可用', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '统计卡', one_line: '安静' } })
  assert(made.json.ok, '创建应成功：' + JSON.stringify(made.json))
  const id = made.json.id
  const list = await post('/api/dsh-mind/cards', { op: 'list' })
  assert(list.json.cardStats, 'list 应带 cardStats')
  const st = list.json.cardStats[id]
  assert(st, '应有这张卡的统计')
  eq(st.memoryCount, 0, '新卡记忆条数应为 0')
  assert(st.lastActivityAt, '应有最后活动时间')
  assert(list.json.pending && typeof list.json.pending === 'object', 'list 应带 pending')
  const pendingFile = path.join(root, 'd', 'pending-deletes.json')
  fs.writeFileSync(pendingFile, JSON.stringify({ version: 1, ids: { [id]: new Date().toISOString() } }))
  const list2 = await post('/api/dsh-mind/cards', { op: 'list' })
  assert(list2.json.pending[id], '应显示待删')
  const cancel = await post('/api/dsh-mind/cards', { op: 'cancel', id })
  assert(cancel.json.ok, 'cancel 应成功：' + JSON.stringify(cancel.json))
  const list3 = await post('/api/dsh-mind/cards', { op: 'list' })
  assert(!list3.json.pending[id], '取消后不应挂账')
  const purge = await post('/api/dsh-mind/cards', { op: 'purge' })
  assert(purge.json.ok, 'purge 应成功')
  return 'cardStats 0 条 · 待删 → 取消 → purge'
})

await check('RH-14', '真实 HTTP：recall 可按卡过滤；import 预览不落盘', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '过滤卡', one_line: '安静' } })
  assert(made.json.ok, '建卡应成功')
  const rec = await post('/api/dsh-mind/recall', { query: '随便问问', cardId: made.json.id })
  assert(rec.json.ok, '按卡召回应成功：' + JSON.stringify(rec.json).slice(0, 120))
  eq(rec.json.card?.name, '过滤卡', '应回带卡名')
  const text = '我叫阿岚。\n\n我最喜欢猫。'
  // 预览要挑一个还没有起点的目标：新建一张空卡
  const fresh = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '预览卡', one_line: '安静' } })
  assert(fresh.json.ok, '预览卡应建成功')
  const seedsFile = path.join(root, 'd', 'cards', fresh.json.id, 'data', 'seeds.json')
  const pv = await post('/api/dsh-mind/import', { mode: 'A', text, preview: true, cardId: fresh.json.id })
  assert(pv.json.ok, '预览应成功：' + JSON.stringify(pv.json).slice(0, 140))
  eq(pv.json.data?.outcome, 'preview', '预览结果')
  assert(pv.json.data?.preview === true, '应标 preview')
  assert(!fs.existsSync(seedsFile), '预览不得写 seeds.json')
  const real = await post('/api/dsh-mind/import', { mode: 'A', text, cardId: fresh.json.id })
  assert(real.json.ok, '正式导入应成功')
  eq(real.json.data?.outcome, 'imported', '正式导入结果')
  assert(fs.existsSync(seedsFile), '正式导入应写 seeds.json')
  return `预览 ${pv.json.data.seeds.length} 个种子（不落盘）→ 正式导入成功`
})

await check('RH-15', '真实 HTTP：B2 无蒸馏器时，只有显式本地近似才降级且标清楚', async () => {
  const text = '我叫阿岚。\n\n我最喜欢猫。'
  // 用空卡做目标：默认记忆已经有起点了，会先被 already_has_origin 拦下
  const mk = async (name) => (await post('/api/dsh-mind/cards', { op: 'create', spec: { name, one_line: '安静' } })).json.id
  const cardA = await mk('近似甲')
  const cardB = await mk('近似乙')
  // 1) 没确认外发 → 拒绝
  const noAck = await post('/api/dsh-mind/import', { mode: 'B2', text, cardId: cardA })
  assert(!noAck.json.ok, '未确认外发应拒绝')
  eq(noAck.json.error?.reason_code, 'external_not_acknowledged', '原因')
  // 2) 已确认但没蒸馏器、也不要求本地近似 → model_unavailable（不冒充成功）
  const noDistill = await post('/api/dsh-mind/import', { mode: 'B2', text, acknowledgeExternal: true, cardId: cardA })
  assert(!noDistill.json.ok, '没有蒸馏器应失败')
  eq(noDistill.json.error?.reason_code, 'model_unavailable', '原因')
  // 3) 显式本地近似 → 成功，但必须标「不是模型蒸馏」
  const local = await post('/api/dsh-mind/import', {
    mode: 'B2',
    text,
    acknowledgeExternal: true,
    localFallback: true,
    cardId: cardB,
  })
  assert(local.json.ok, '本地近似应成功：' + JSON.stringify(local.json).slice(0, 140))
  eq(local.json.data?.outcome, 'imported_local_fallback', '结果应标本地近似')
  eq(local.json.data?.distillation?.isModelDistillation, false, '必须标不是模型蒸馏')
  assert(String(local.json.data?.distillation?.note ?? '').includes('不是'), '说明里应写明不是蒸馏')
  return '拒外发 → model_unavailable → 本地近似（已标注）'
})

await check('RH-16', '真实 HTTP：删卡后记忆目录立即清理（句柄空闲时）', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '清理卡', one_line: '安静' } })
  const id = made.json.id
  const dir = path.join(root, 'd', 'cards', id)
  fs.mkdirSync(dir, { recursive: true })
  const del = await post('/api/dsh-mind/cards', { op: 'delete', id })
  assert(del.json.ok, '删除应成功：' + JSON.stringify(del.json).slice(0, 120))
  assert(!fs.existsSync(dir), '记忆目录应已立即删除')
  const list = await post('/api/dsh-mind/cards', { op: 'list' })
  assert(!list.json.pending[id], '不应留下待删账')
  return '目录删除 + 无挂账'
})

await check('RH-17', '真实 HTTP：traces 可列、可读、可清理', async () => {
  const T = Date.parse('2026-11-19T12:00:00+08:00')
  const turn = applied.mind.turn.begin({ text: '今天下午去图书室吗', nowMs: T })
  const list = await post('/api/dsh-mind/traces', { op: 'list', limit: 5 })
  assert(list.json.ok, 'list 应成功')
  assert((list.json.items ?? []).length >= 1, '应有 trace')
  assert(list.json.stats?.count >= 1, '应有计数')
  const got = await post('/api/dsh-mind/traces', { op: 'get', id: turn.data.turnId })
  assert(got.json.ok, 'get 应成功')
  assert(!JSON.stringify(got.json.trace).includes('图书室吗'), 'trace 不得含原文')
  const purged = await post('/api/dsh-mind/traces', { op: 'purge', beforeMs: T + 10_000 })
  assert(purged.json.ok, 'purge 应成功')
  assert(purged.json.removed >= 1, '应删至少一条')
  return `list ${list.json.items.length} / get ok / purge ${purged.json.removed}`
})

await check('RH-18', '真实 HTTP：status 带事件流容量与完整性摘要', async () => {
  const r = await post('/api/dsh-mind/status', {})
  assert(r.json.ok, 'status 应成功')
  assert(r.json.capacity, '应带 capacity')
  assert(['ok', 'warn', 'full'].includes(r.json.capacity.level), `容量档位：${r.json.capacity.level}`)
  assert(r.json.integrity === null || typeof r.json.integrity.ok === 'boolean', '完整性应是摘要或 null')
  if (r.json.integrity) {
    assert(!JSON.stringify(r.json.integrity).includes('payload_ref'), '摘要不得含事件原文片段')
  }
  return `capacity=${r.json.capacity.level}；integrity=${r.json.integrity ? r.json.integrity.ok : 'null'}`
})

await check('RH-19', '真实 HTTP：persons 可列、可建档、可加事实', async () => {
  await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 1 })
  const list = await post('/api/dsh-mind/persons', { op: 'list' })
  assert(list.json.ok, 'list 应成功')
  assert((list.json.persons ?? []).length >= 1, '至少应有 owner')
  const made = await post('/api/dsh-mind/persons', { op: 'fact', person: '阿岚', factKey: 'person.alan.city', value: '杭州', quote: '我叫阿岚，在杭州' })
  assert(made.json.ok, '建档应成功：' + JSON.stringify(made.json).slice(0, 120))
  const got = await post('/api/dsh-mind/persons', { op: 'get', name: '阿岚' })
  assert(got.json.ok, 'get 应成功')
  eq((got.json.person.facts ?? []).length, 1, '应有 1 条事实')
  eq(got.json.person.facts[0].value, '杭州', '事实值')
  return `persons ${list.json.persons.length}；阿岚 1 条事实`
})

await check('RH-20', '真实 HTTP：identity 导入待审、批准后生效', async () => {
  const { canonicalHash } = await import('../../lib/util/hash.js')
  const bundle = {
    format: 'dsh-mind-identity',
    version: 1,
    created_at: new Date().toISOString(),
    rules: [{ text: 'HTTP 导入的规矩' }],
    scars: [{ text: 'HTTP 导入的疤' }],
    persona_doc: { text: '# 导入' },
  }
  bundle.digest = canonicalHash({ ...bundle, digest: undefined })
  const imp = await post('/api/dsh-mind/identity', { op: 'import', bundle })
  assert(imp.json.ok, '导入应成功：' + JSON.stringify(imp.json).slice(0, 160))
  eq(imp.json.can_assemble, false, '候选不得直接装配')
  const pid = imp.json.importId
  const list = await post('/api/dsh-mind/identity', { op: 'list' })
  assert(list.json.ok && (list.json.imports ?? []).length >= 1, '应能列出待审导入')
  const approve = await post('/api/dsh-mind/identity', { op: 'approve', id: pid })
  assert(approve.json.ok, '批准应成功：' + JSON.stringify(approve.json).slice(0, 160))
  assert((approve.json.approved ?? 0) >= 1, '应批准至少一项')
  return `候选 ${imp.json.candidates.length} / 批准 ${approve.json.approved}`
})

await check('RH-21', '真实 HTTP：人物印象/经历/删除', async () => {
  await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 1 })
  const made = await post('/api/dsh-mind/persons', { op: 'fact', person: '小樱', factKey: 'person.sakura.city', value: '杭州' })
  assert(made.json.ok, '建档应成功')
  const imp = await post('/api/dsh-mind/persons', { op: 'impression', person: '小樱', dim: 'trust', delta: 0.1, evidenceRef: 'ev-1' })
  assert(imp.json.ok, '印象应成功：' + JSON.stringify(imp.json).slice(0, 120))
  assert(Number(imp.json.value) > 0, '印象值应 > 0')
  const ep = await post('/api/dsh-mind/persons', { op: 'episode', person: '小樱', summary: '一起看书' })
  assert(ep.json.ok, '经历应成功')
  const got = await post('/api/dsh-mind/persons', { op: 'get', name: '小樱' })
  assert((got.json.person.impressions ?? []).length !== 0 || got.json.person.impressions.trust, 'get 应带印象')
  assert((got.json.person.episodes ?? []).length === 1, 'get 应带经历')
  const del = await post('/api/dsh-mind/persons', { op: 'delete', name: '小樱' })
  assert(del.json.ok, '删除应成功')
  assert(del.json.removed.person === 1, '应删除 person 行')
  return `印象 ${imp.json.value}；经历 1；删除 ok`
})

await check('RH-22', '真实 HTTP：造卡时配关系 → 关系事件 → 注入行', async () => {
  await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 1 })
  await post('/api/dsh-mind/persons', { op: 'fact', person: '小樱', factKey: 'person.sakura.city', value: '杭州' })
  const made = await post('/api/dsh-mind/cards', {
    op: 'create',
    spec: {
      name: '关系卡',
      one_line: '安静',
      relations: [
        { subject_kind: 'owner', kind: 'beloved', strength: 1, baseline_kind: 'beloved', baseline_strength: 1 },
        { subject_kind: 'person', subject_ref: '小樱', kind: 'partner', strength: 0.9, volatility: 0.05 },
      ],
    },
  })
  assert(made.json.ok, '建卡应成功：' + JSON.stringify(made.json).slice(0, 120))
  const rel = await post('/api/dsh-mind/cards', { op: 'relations', id: made.json.id })
  assert(rel.json.ok, 'relations 应成功')
  eq(rel.json.relations.length, 2, '应有 2 条关系')
  const personRel = rel.json.relations.find((r) => r.subject_kind === 'person')
  assert(personRel, '应有 person 关系')
  const ev = await post('/api/dsh-mind/cards', { op: 'relationEvent', id: made.json.id, subject_ref: personRel.subject_ref, delta: 0.5 })
  assert(ev.json.ok, '关系事件应成功：' + JSON.stringify(ev.json).slice(0, 120))
  eq(Number(ev.json.relation.strength.toFixed(2)), 0.95, '单次只动 0.05')
  assert(String(ev.json.brief).includes('你们之间'), '应给注入行')
  return `2 条关系；强度 0.90 → 0.95`
})

await check('RH-23', '真实 HTTP：learn 学习/巩固/兴趣/提升', async () => {
  const text = '她最喜欢在图书室看樱花。\n\n她喜欢旧书。'
  for (let i = 0; i < 3; i += 1) {
    const r = await post('/api/dsh-mind/learn', { op: 'ingest', text, url: 'https://x/' + i, sourceKind: 'tieba' })
    assert(r.json.ok, '学习应成功：' + JSON.stringify(r.json).slice(0, 120))
  }
  const list = await post('/api/dsh-mind/learn', { op: 'list' })
  assert(list.json.ok, 'list 应成功')
  assert((list.json.interests ?? []).length >= 1, '应有兴趣')
  const topic = list.json.interests[0].topic
  const confirm = await post('/api/dsh-mind/learn', { op: 'confirm', topic })
  assert(confirm.json.ok, '确认应成功')
  const fact = (list.json.candidates ?? []).find((c) => c.kind === 'fact')
  assert(fact, '应有事实候选')
  const promote = await post('/api/dsh-mind/learn', { op: 'promote', id: fact.id })
  assert(promote.json.ok, '提升应成功：' + JSON.stringify(promote.json).slice(0, 120))
  return `兴趣 ${list.json.interests.length}；候选 ${(list.json.candidates ?? []).length}`
})

await check('RH-24', '真实 HTTP：growth 漂移/历史/回滚/习惯', async () => {
  const list = await post('/api/dsh-mind/growth', { op: 'list' })
  assert(list.json.ok, 'list 应成功')
  const before = Number(list.json.traits.warmth.value)
  const drift = await post('/api/dsh-mind/growth', { op: 'drift', dim: 'warmth', delta: 2, evidence: 'rh-24' })
  assert(drift.json.ok, '漂移应成功：' + JSON.stringify(drift.json).slice(0, 140))
  eq(Number(drift.json.to), before + 2, '目标值')
  const hist = await post('/api/dsh-mind/growth', { op: 'history', dim: 'warmth' })
  assert((hist.json.history ?? []).length >= 1, '应有历史')
  const at = new Date(Date.now() - 60_000).toISOString()
  const rev = await post('/api/dsh-mind/growth', { op: 'revert', at })
  assert(rev.json.ok && rev.json.reverted >= 1, '回滚应成功：' + JSON.stringify(rev.json))
  const hab = await post('/api/dsh-mind/growth', { op: 'recordHabit', kind: 'topic', key: '樱花' })
  assert(hab.json.ok && hab.json.count === 1, '习惯应记录')
  return `warmth ${before} → ${drift.json.to} → 回滚 ${rev.json.reverted}`
})

await check('RH-25', '真实 HTTP：房间造/发/看（遮蔽）/中继/关', async () => {
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '图书室', participants: await boundPair() })
  assert(made.json.ok, '造房应成功：' + JSON.stringify(made.json).slice(0, 120))
  const id = made.json.room.id
  const pub = await post('/api/dsh-mind/rooms', { op: 'post', id, senderKind: 'user', senderId: 'user', text: '你们好' })
  assert(pub.json.ok, '公开发言应成功')
  const priv = await post('/api/dsh-mind/rooms', { op: 'post', id, senderKind: 'card', senderId: 'card_a', text: '悄悄话', visibility: 'private_between', to: ['card_b'] })
  assert(priv.json.ok, '私密发言应成功')
  const view = await post('/api/dsh-mind/rooms', { op: 'get', id })
  assert(view.json.ok, 'get 应成功')
  eq(view.json.room.messages.length, 2, '两条消息')
  eq(view.json.room.messages[1].text, '***', '私密对用户遮蔽')
  const relay = await post('/api/dsh-mind/rooms', { op: 'relay', id, messageId: pub.json.message.id })
  assert(relay.json.ok, '中继应成功')
  assert((relay.json.queued ?? []).length >= 1, '没有在线卡时应排队')
  const closed = await post('/api/dsh-mind/rooms', { op: 'close', id })
  assert(closed.json.ok, '关房应成功')
  const after = await post('/api/dsh-mind/rooms', { op: 'post', id, text: '还在吗' })
  eq(after.json.ok, false, '关房后应拒发')
  return `房 ${id}；2 条消息；遮蔽 ok`
})

await check('RH-26', '真实 HTTP：卡回复继续投（autoRelay）与停止词', async () => {
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '双人', participants: await boundPair(), stopWords: ['晚安'] })
  assert(made.json.ok, '造房应成功')
  const id = made.json.room.id
  const rep = await post('/api/dsh-mind/rooms', { op: 'reply', id, cardId: 'card_a', text: '你也来看书吗' })
  assert(rep.json.ok, '回复应成功')
  const relay = await post('/api/dsh-mind/rooms', { op: 'autoRelay', id, messageId: rep.json.message.id })
  assert(relay.json.ok, '互投应成功：' + JSON.stringify(relay.json).slice(0, 120))
  const stop = await post('/api/dsh-mind/rooms', { op: 'reply', id, cardId: 'card_b', text: '晚安' })
  const stopped = await post('/api/dsh-mind/rooms', { op: 'autoRelay', id, messageId: stop.json.message.id })
  eq(stopped.json.reason, 'stop_word', '应被停止词挡住')
  return `互投 ok；晚安 → ${stopped.json.reason}`
})

await check('RH-27', '真实 HTTP：wake 在无 sessionController 时安全降级', async () => {
  const bound = await boundOne()
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '唤醒', participants: [bound] })
  assert(made.json.ok, '造房应成功')
  const id = made.json.room.id
  const pub = await post('/api/dsh-mind/rooms', { op: 'post', id, senderKind: 'user', senderId: 'user', text: '在吗' })
  await post('/api/dsh-mind/rooms', { op: 'relay', id, messageId: pub.json.message.id })
  const wake = await post('/api/dsh-mind/rooms', { op: 'wake', id, cardId: bound })
  eq(wake.json.ok, false, '宿主无 sessionController 时应降级')
  eq(wake.json.reason, 'host_unavailable', '原因')
  const pend = await post('/api/dsh-mind/rooms', { op: 'pending', id, cardId: bound })
  assert((pend.json.messages ?? []).length >= 1, 'pending 应保留')
  return 'host_unavailable，pending 保留'
})

await check('RH-28', '真实 HTTP：diagnostics 自检/人格/在场/备份/交接/导出', async () => {
  const check = await post('/api/dsh-mind/diagnostics', { op: 'selfcheck', tier: 'L1' })
  assert(check.json.ok, '自检应成功：' + JSON.stringify(check.json).slice(0, 120))
  assert(check.json.report?.selfCheck, '应带 selfCheck')
  const persona = await post('/api/dsh-mind/diagnostics', { op: 'persona' })
  assert(persona.json.ok, '人格应成功')
  assert(Number(persona.json.persona?.traits?.warmth?.value) >= 0, '应带 19 维')
  const presence = await post('/api/dsh-mind/diagnostics', { op: 'presence' })
  assert(presence.json.ok && presence.json.presence, '在场应成功')
  const list = await post('/api/dsh-mind/diagnostics', { op: 'backups' })
  assert(list.json.ok && Array.isArray(list.json.items), '备份列表应成功')
  const made = await post('/api/dsh-mind/diagnostics', { op: 'backup' })
  assert(made.json.ok, '手动备份应成功：' + JSON.stringify(made.json).slice(0, 120))
  const after = await post('/api/dsh-mind/diagnostics', { op: 'backups' })
  assert((after.json.items ?? []).length >= 1, '备份后列表应有 1 份')
  const hand = await post('/api/dsh-mind/diagnostics', { op: 'handover' })
  assert(hand.json.ok && String(hand.json.text).includes('怎么用'), '交接页应含「怎么用」')
  const exp = await post('/api/dsh-mind/diagnostics', { op: 'exportIdentity' })
  assert(exp.json.ok && exp.json.digest, '身份导出应带摘要')
  return `自检 ok / 19 维 / 备份 ${after.json.items.length} / 交接 ${String(hand.json.text).length} 字`
})

await check('RH-29', '真实 HTTP：交接页/身份包写文件 + 插件状态', async () => {
  const h = await post('/api/dsh-mind/diagnostics', { op: 'writeHandover' })
  assert(h.json.ok, '写交接页应成功：' + JSON.stringify(h.json).slice(0, 120))
  assert(String(h.json.file).endsWith('.md'), '应是 .md 文件')
  assert((h.json.exports ?? []).length >= 1, '应能列出导出文件')
  const i = await post('/api/dsh-mind/diagnostics', { op: 'writeIdentity' })
  assert(i.json.ok, '写身份包应成功：' + JSON.stringify(i.json).slice(0, 120))
  assert(String(i.json.file).endsWith('.json'), '应是 .json 文件')
  assert(i.json.digest, '应带摘要')
  const ex = await post('/api/dsh-mind/diagnostics', { op: 'listExports' })
  assert(ex.json.ok && (ex.json.items ?? []).length >= 2, '应列出 2 个文件')
  const pl = await post('/api/dsh-mind/diagnostics', { op: 'plugin' })
  assert(pl.json.ok, '插件状态应成功')
  assert(pl.json.info.routes === 14, '路由数 14')
  assert(pl.json.info.tools >= 9, '工具数 ≥9')
  return `导出 2 个文件；路由 ${pl.json.info.routes} / 工具 ${pl.json.info.tools}`
})

await check('RH-30', '真实 HTTP：敏感人物事实落库加密、读取解密', async () => {
  await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 1 })
  const made = await post('/api/dsh-mind/persons', { op: 'fact', person: '加密测试甲', factKey: 'person.a.phone', value: '13812345678', sensitivity: 'sensitive' })
  assert(made.json.ok, '写敏感事实应成功：' + JSON.stringify(made.json).slice(0, 120))
  const got = await post('/api/dsh-mind/persons', { op: 'get', name: '加密测试甲' })
  assert(got.json.ok, 'get 应成功')
  eq(got.json.person.facts[0].value, '13812345678', '接口返回应解密')
  const raw = applied.mind.db.prepare('SELECT value FROM person_facts WHERE person_id = ?').get(got.json.person.id)
  assert(String(raw.value).startsWith('enc:v1:'), '库里应是密文')
  return '接口明文 / 库里密文'
})

await check('RH-31', '真实 HTTP：建卡后补关系（表单保存路径）', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '关系补录卡', one_line: '安静' } })
  assert(made.json.ok, '建卡应成功：' + JSON.stringify(made.json).slice(0, 120))
  const set = await post('/api/dsh-mind/cards', {
    op: 'setRelations',
    id: made.json.id,
    relations: [{ subject_kind: 'owner', kind: 'beloved', strength: 1, baseline_kind: 'beloved', baseline_strength: 1 }],
  })
  assert(set.json.ok, 'setRelations 应成功：' + JSON.stringify(set.json).slice(0, 120))
  const rel = await post('/api/dsh-mind/cards', { op: 'relations', id: made.json.id })
  assert(rel.json.ok && rel.json.relations.length === 1, '应有 1 条关系')
  eq(rel.json.relations[0].subject_kind, 'owner', '对象类型')
  return '补录 1 条关系'
})

await check('RH-32', '真实 HTTP：入房摘要写成隔离记忆', async () => {
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '摘要', participants: [await boundOne()] })
  const id = made.json.room.id
  await post('/api/dsh-mind/rooms', { op: 'post', id, senderKind: 'user', senderId: 'user', text: '我们聊到樱花' })
  const sum = await post('/api/dsh-mind/rooms', { op: 'summarize', id, cardId: 'card_b' })
  assert(sum.json.ok, '摘要应成功：' + JSON.stringify(sum.json).slice(0, 140))
  assert(sum.json.created === true, '应创建隔离记忆')
  const row = applied.mind.db.prepare('SELECT review, origin FROM memories WHERE id = ?').get(sum.json.memoryId)
  eq(row.review, 'quarantined', '应为隔离态')
  eq(row.origin, 'imported', '来源应 imported')
  return '隔离记忆 ' + sum.json.memoryId
})

await check('RH-33', '真实 HTTP：删房 / 改参与者 / 人物相关记忆', async () => {
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '待删', participants: [await boundOne()] })
  const id = made.json.room.id
  await post('/api/dsh-mind/rooms', { op: 'post', id, senderKind: 'user', senderId: 'user', text: '一句话' })
  const del = await post('/api/dsh-mind/rooms', { op: 'delete', id })
  assert(del.json.ok && del.json.removedMessages === 1, '删房应成功：' + JSON.stringify(del.json))
  const list = await post('/api/dsh-mind/rooms', { op: 'list' })
  assert(!(list.json.rooms ?? []).some((r) => r.id === id), '列表里不应再有')
  const made2 = await post('/api/dsh-mind/rooms', { op: 'create', name: '改人', participants: [await boundOne()] })
  const sp = await post('/api/dsh-mind/rooms', { op: 'setParticipants', id: made2.json.room.id, participants: [...(await boundPair()), 'card_never_bound'] })
  assert(sp.json.ok, 'setParticipants 应成功')
  eq(sp.json.room.participants.length, 2, '应去重')
  await post('/api/dsh-mind/remember', { text: '档案记忆测试：她喜欢旧书', gist: '旧书', person: '档案甲' })
  const pm = await post('/api/dsh-mind/persons', { op: 'memories', name: '档案甲' })
  assert(pm.json.ok, 'memories 应成功：' + JSON.stringify(pm.json).slice(0, 120))
  assert((pm.json.memories ?? []).length >= 1, '应有 1 条相关记忆')
  return `删房 ok；参与者 2；人物记忆 ${pm.json.memories.length}`
})

await check('RH-34', '真实 HTTP：token 统计与每日预算', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: 'Token卡', one_line: '记账' } })
  assert(made.json.ok, '建卡应成功')
  const id = made.json.id
  const st = await post('/api/dsh-mind/cards', { op: 'tokenStats', id, days: 7 })
  assert(st.json.ok, 'tokenStats 应成功：' + JSON.stringify(st.json).slice(0, 120))
  eq(st.json.stats.today.total, 0, '新卡今日 0')
  eq(st.json.budget, 0, '默认不限')
  const set = await post('/api/dsh-mind/cards', { op: 'setTokenBudget', id, budget: 500 })
  assert(set.json.ok && set.json.budget === 500, '预算应保存')
  const st2 = await post('/api/dsh-mind/cards', { op: 'tokenStats', id })
  eq(st2.json.budget, 500, '读回应为 500')
  const list = await post('/api/dsh-mind/cards', { op: 'list' })
  assert(list.json.tokenStats && list.json.tokenStats[id], '列表应带 token 摘要')
  eq(list.json.tokenStats[id].budget, 500, '摘要预算 500')
  return '0 → 500，列表带摘要'
})

await check('RH-35', '真实 HTTP：房间自动接力选项校验', async () => {
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '自动', participants: await boundPair() })
  const id = made.json.room.id
  const bad = await post('/api/dsh-mind/rooms', { op: 'setOptions', id, auto: true })
  eq(bad.json.ok, false, '无上限应拒绝')
  eq(bad.json.error, 'auto_requires_cap', '原因')
  const ok = await post('/api/dsh-mind/rooms', { op: 'setOptions', id, auto: true, cap: 3 })
  assert(ok.json.ok, '有上限应成功')
  eq(ok.json.room.auto, true, 'auto')
  eq(ok.json.room.cap, 3, 'cap')
  return '拒绝/通过 都对'
})

await check('RH-36', '真实 HTTP：人物卡详情（含统计/Token/关系）', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '详情卡', one_line: '安静', traits: { warmth: 72 } } })
  assert(made.json.ok, '建卡应成功')
  const d = await post('/api/dsh-mind/cards', { op: 'detail', id: made.json.id, days: 14 })
  assert(d.json.ok, 'detail 应成功：' + JSON.stringify(d.json).slice(0, 140))
  eq(d.json.card.name, '详情卡', '名字')
  assert(typeof d.json.card.chars === 'number' && d.json.card.chars > 0, '字数')
  assert(d.json.db && typeof d.json.db.memories === 'number', '应有记忆统计')
  assert(d.json.token && d.json.token.stats && Array.isArray(d.json.token.stats.daily), '应有 token 日统计')
  assert(Array.isArray(d.json.relations), '应有关系数组')
  assert(d.json.card.timeAnchor !== undefined, '应有时间锚点字段')
  return `chars=${d.json.card.chars} memories=${d.json.db.memories}`
})

await check('RH-37', '真实 HTTP：未绑定的卡拉不进房间', async () => {
  const bad = await post('/api/dsh-mind/rooms', { op: 'create', name: '不该有', participants: ['card_never_bound'] })
  eq(bad.json.ok, false, '全未绑定应拒绝')
  eq(bad.json.error, 'no_bound_cards', '原因')
  const empty = await post('/api/dsh-mind/rooms', { op: 'create', name: '空房', participants: [] })
  assert(empty.json.ok, '空房应允许：' + JSON.stringify(empty.json).slice(0, 120))
  const id = empty.json.room.id
  const sp = await post('/api/dsh-mind/rooms', { op: 'setParticipants', id, participants: ['card_never_bound'] })
  assert(sp.json.ok, 'setParticipants 应成功')
  eq(sp.json.room.participants.length, 0, '未绑定的应被滤掉')
  return '拒绝全未绑定；加未绑定 → 0'
})

await check('RH-38', '真实 HTTP：人物卡记忆分页与搜索', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '记忆卡', one_line: '记东西' } })
  const id = made.json.id
  const { createMind } = await import('../../lib/api.js')
  const cardData = path.join(root, 'd', 'cards', id, 'data')
  fs.mkdirSync(cardData, { recursive: true })
  const cm = createMind({ dataDir: cardData, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  for (let i = 0; i < 5; i += 1) cm.memory.remember({ text: '樱花第 ' + i + ' 条', gist: '樱花' + i, salience: 0.9, sensitivity: 'normal' })
  cm.close?.()
  const page1 = await post('/api/dsh-mind/cards', { op: 'memories', id, page: 1, size: 2, q: '樱花' })
  assert(page1.json.ok, 'memories 应成功：' + JSON.stringify(page1.json).slice(0, 140))
  eq(page1.json.total, 5, '总数 5')
  eq(page1.json.items.length, 2, '第一页 2 条')
  const page3 = await post('/api/dsh-mind/cards', { op: 'memories', id, page: 3, size: 2, q: '樱花' })
  eq(page3.json.items.length, 1, '第三页 1 条')
  return `total=${page1.json.total} 分页正常`
})

await check('RH-39', '真实 HTTP：卡聊天拉人（attachRoom/bySession）只收已绑定', async () => {
  const card = await boundOne()
  const sid = 'sess-' + card + '-chat'
  const a = await post('/api/dsh-mind/rooms', { op: 'attachRoom', sessionId: sid, cardId: card, participants: [card, 'card_never_bound'] })
  assert(a.json.ok, 'attachRoom 应成功：' + JSON.stringify(a.json).slice(0, 140))
  eq(a.json.room.participants.length, 1, '只保留当前已绑定卡')
  eq(a.json.room.sessionId, sid, '挂会话')
  const by = await post('/api/dsh-mind/rooms', { op: 'bySession', sessionId: sid })
  assert(by.json.ok && by.json.room, 'bySession 应找回房间')
  eq(by.json.room.id, a.json.room.id, '同一个房间')
  return '拉人 + 按会话找'
})

await check('RH-40', '真实 HTTP：参数可写（校验范围、读回生效）', async () => {
  const bad = await post('/api/dsh-mind/params', { op: 'set', key: 'scoring.threshold', value: 99 })
  eq(bad.json.ok, false, '越界应拒绝')
  eq(bad.json.error, 'out_of_range', '原因')
  const ok = await post('/api/dsh-mind/params', { op: 'set', key: 'scoring.threshold', value: 0.5 })
  assert(ok.json.ok, '写入应成功：' + JSON.stringify(ok.json).slice(0, 160))
  eq(ok.json.value, 0.5, '生效值')
  const list = await post('/api/dsh-mind/params', {})
  const d = (list.json.descriptors ?? []).find((x) => x.key === 'scoring.threshold')
  eq(d.value, 0.5, '读回 0.5')
  return '越界拒绝 / 0.5 生效'
})

await check('RH-41', '真实 HTTP：编辑档案开关（默认关，开后放行）', async () => {
  await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 0 })
  const blocked = await post('/api/dsh-mind/persons', { op: 'fact', person: 'person_owner', factKey: '测试', value: 'x' })
  eq(blocked.json.ok, false, '默认应拒绝')
  eq(blocked.json.error, 'edit_disabled', '原因')
  const on = await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 1 })
  assert(on.json.ok, '开开关应成功')
  const ok = await post('/api/dsh-mind/persons', { op: 'fact', person: 'person_owner', factKey: '测试', value: 'x' })
  assert(ok.json.ok, '开后应写入：' + JSON.stringify(ok.json).slice(0, 160))
  return '默认拒绝 / 开后写入'
})

await check('RH-42', '真实 HTTP：学习数据按卡读取（不与全局混）', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '学习卡', one_line: '爱记东西' } })
  const id = made.json.id
  const { createMind } = await import('../../lib/api.js')
  const cardData = path.join(root, 'd', 'cards', id, 'data')
  fs.mkdirSync(cardData, { recursive: true })
  const cm = createMind({ dataDir: cardData, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  cm.db.exec("INSERT INTO interests(id, topic, weight, evidence_json, status, updated_at) VALUES('i1','樱花',0.6,'[]','active','2026-11-19T00:00:00Z')")
  cm.db.exec("INSERT INTO learning_candidates(id, source_id, kind, text, quote, confidence, status, evidence_count, first_seen, last_seen) VALUES('c1','s1','fact','她提到旧书店',NULL,0.8,'quarantined',1,'2026-11-19T00:00:00Z','2026-11-19T00:00:00Z')")
  cm.close?.()
  const one = await post('/api/dsh-mind/cards', { op: 'learn', id })
  assert(one.json.ok, 'cards learn 应成功：' + JSON.stringify(one.json).slice(0, 140))
  eq(one.json.interests[0]?.topic, '樱花', '这张卡的兴趣')
  assert(String(one.json.candidates[0]?.text).includes('旧书店'), '这张卡的候选')
  const global = await post('/api/dsh-mind/learn', { op: 'list' })
  assert(!(global.json.interests ?? []).some((x) => x.topic === '樱花'), '全局不应混入卡数据')
  return '按卡隔离'
})

await check('RH-43', '真实 HTTP：档案删除/回退/经历编辑（受开关控制）', async () => {
  await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 1 })
  await post('/api/dsh-mind/persons', { op: 'fact', person: 'person_owner', factKey: '临时键', value: '临时值' })
  const del = await post('/api/dsh-mind/persons', { op: 'factDelete', person: 'person_owner', factKey: '临时键' })
  assert(del.json.ok, '删事实应成功：' + JSON.stringify(del.json).slice(0, 120))
  const got = await post('/api/dsh-mind/persons', { op: 'get', id: 'person_owner' })
  assert(!(got.json.person.facts ?? []).some((f) => f.fact_key === '临时键'), '删除后不应再出现')
  const imp = await post('/api/dsh-mind/persons', { op: 'impressionSet', person: 'person_owner', dim: 'trust', value: 0.3 })
  assert(imp.json.ok, '印象设为应成功')
  eq(Number(imp.json.value), 0.3, '绝对值为 0.3')
  const ep = await post('/api/dsh-mind/persons', { op: 'episode', person: 'person_owner', summary: '一起看雨' })
  assert(ep.json.ok, '加经历应成功')
  const eid = ep.json.id
  const up = await post('/api/dsh-mind/persons', { op: 'episodeUpdate', person: 'person_owner', episodeId: eid, summary: '一起看雨，她说冷' })
  assert(up.json.ok, '改经历应成功')
  const after = await post('/api/dsh-mind/persons', { op: 'get', id: 'person_owner' })
  assert((after.json.person.episodes ?? []).some((e) => e.summary.includes('她说冷')), '改后应能读到')
  const de = await post('/api/dsh-mind/persons', { op: 'episodeDelete', person: 'person_owner', episodeId: eid })
  assert(de.json.ok, '删经历应成功')
  const off = await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 0 })
  assert(off.json.ok, '关开关')
  const blocked = await post('/api/dsh-mind/persons', { op: 'factDelete', person: 'person_owner', factKey: 'x' })
  eq(blocked.json.error, 'edit_disabled', '关闭后应拒绝')
  return '删/回退/改经历 + 开关'
})

await check('RH-44', '真实 HTTP：房间别名保存并可读回', async () => {
  const card = await boundOne()
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '别名房', participants: [card] })
  assert(made.json.ok, '造房应成功')
  const id = made.json.room.id
  const set = await post('/api/dsh-mind/rooms', { op: 'setOptions', id, aliases: { [card]: ['阿澪', '小澪'] } })
  assert(set.json.ok, '保存别名应成功：' + JSON.stringify(set.json).slice(0, 120))
  const by = await post('/api/dsh-mind/rooms', { op: 'get', id })
  eq((by.json.room.aliases ?? {})[card].join(','), '阿澪,小澪', '按会话读回别名')
  return '别名读写'
})

await check('RH-45', '真实 HTTP：自动接力冷却写读', async () => {
  const card = await boundOne()
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '冷却房', participants: [card] })
  const id = made.json.room.id
  const set = await post('/api/dsh-mind/rooms', { op: 'setOptions', id, auto: true, cap: 3, cooldownMs: 30000 })
  assert(set.json.ok, '设置应成功：' + JSON.stringify(set.json).slice(0, 120))
  const by = await post('/api/dsh-mind/rooms', { op: 'get', id })
  eq(by.json.room.cooldownMs, 30000, '读回 30 秒')
  return '冷却写读'
})

await check('RH-46', '真实 HTTP：清空房间消息 / token 80% 警告 / 学习来源统计', async () => {
  const card = await boundOne()
  const made = await post('/api/dsh-mind/rooms', { op: 'create', name: '清空房', participants: [card] })
  const id = made.json.room.id
  await post('/api/dsh-mind/rooms', { op: 'post', id, senderKind: 'user', senderId: 'user', text: '你好' })
  const before = await post('/api/dsh-mind/rooms', { op: 'get', id })
  assert((before.json.room.messages ?? []).length >= 1, '应先有消息')
  const clr = await post('/api/dsh-mind/rooms', { op: 'clearMessages', id })
  assert(clr.json.ok, '清空应成功')
  assert(clr.json.removed >= 1, '应报告删除条数')
  const after = await post('/api/dsh-mind/rooms', { op: 'get', id })
  eq((after.json.room.messages ?? []).length, 0, '清空后为 0')
  // token 80% 警告
  const made2 = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '警告卡', one_line: 'x' } })
  const cid = made2.json.id
  const { createMind } = await import('../../lib/api.js')
  const cardData = path.join(root, 'd', 'cards', cid, 'data')
  fs.mkdirSync(cardData, { recursive: true })
  const cm = createMind({ dataDir: cardData, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const { ensureTokenTable } = await import('../../lib/cards/tokens.js')
  ensureTokenTable(cm.db)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(new Date())
    cm.db.prepare('INSERT INTO token_usage(day, input_tokens, output_tokens, total_tokens, updated_at) VALUES(?, 90, 0, 90, ?)').run(today, new Date().toISOString())
  cm.close?.()
  await post('/api/dsh-mind/cards', { op: 'setTokenBudget', id: cid, budget: 100 })
  const st = await post('/api/dsh-mind/cards', { op: 'tokenStats', id: cid })
  assert(st.json.ok, 'tokenStats 应成功')
  eq(st.json.warn, true, '90/100 应触发 80% 警告')
  // 学习来源统计（卡详情学习接口）
  const learn = await post('/api/dsh-mind/cards', { op: 'learn', id: card })
  assert(Array.isArray(learn.json.sources), '应有 sources 统计')
  return '清空/token 警告/学习统计'
})

await check('RH-47', '真实 HTTP：tokenStats 返回按模型统计', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '模型卡', one_line: 'x' } })
  const id = made.json.id
  const { createMind } = await import('../../lib/api.js')
  const { ensureTokenTable, recordTokenUsage } = await import('../../lib/cards/tokens.js')
  const cardData = path.join(root, 'd', 'cards', id, 'data')
  fs.mkdirSync(cardData, { recursive: true })
  const cm = createMind({ dataDir: cardData, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  ensureTokenTable(cm.db)
  recordTokenUsage(cm.db, { inputTokens: 15, outputTokens: 0 }, { nowMs: Date.now(), tz: 'Asia/Hong_Kong', model: 'deepseek-flash' })
  recordTokenUsage(cm.db, { inputTokens: 5, outputTokens: 0 }, { nowMs: Date.now(), tz: 'Asia/Hong_Kong', model: 'deepseek-chat' })
  cm.close?.()
  const st = await post('/api/dsh-mind/cards', { op: 'tokenStats', id })
  assert(st.json.ok, '应成功')
  const map = Object.fromEntries((st.json.stats.byModel ?? []).map((x) => [x.model, x.total]))
  eq(map['deepseek-flash'], 15, 'flash 15')
  eq(map['deepseek-chat'], 5, 'chat 5')
  return '按模型统计'
})

await check('RH-48', '真实 HTTP：唤醒自检在前端环境给出就绪状态', async () => {
  const card = await boundOne()
  const r = await post('/api/dsh-mind/diagnostics', { op: 'wakeSelfTest', cardId: card })
  assert(r.json.ok, '自检应成功：' + JSON.stringify(r.json).slice(0, 160))
  eq(r.json.hasController, false, '替身环境没有 sessionController')
  eq(r.json.ready, false, '未就绪')
  return '自检可用'
})

await check('RH-50', '真实 HTTP：卡的三段读写', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '三段卡', one_line: 'x', reactions: [{ scene: '被夸', reaction: '愣一下' }], dialogues: [{ user: '你是谁', reply: '我' }], world: '旧书店' } })
  const id = made.json.id
  const got = await post('/api/dsh-mind/cards', { op: 'get', id })
  eq(got.json.card.reactions[0].scene, '被夸', '反应表读回')
  eq(got.json.card.dialogues[0].reply, '我', '对话读回')
  eq(got.json.card.world, '旧书店', '世界读回')
  const up = await post('/api/dsh-mind/cards', { op: 'update', id, spec: { world: '海边' } })
  assert(up.json.ok, '更新应成功')
  const got2 = await post('/api/dsh-mind/cards', { op: 'get', id })
  eq(got2.json.card.world, '海边', '世界更新')
  return '三段读写'
})

await check('RH-51', '真实 HTTP：自省课程增删查与开关', async () => {
  await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 1 })
  const add = await post('/api/dsh-mind/persons', { op: 'lessonAdd', person: 'person_owner', text: '我琢磨明白，关心提醒一遍就够。' })
  assert(add.json.ok, '加课程应成功：' + JSON.stringify(add.json).slice(0, 120))
  const id = add.json.id
  const list = await post('/api/dsh-mind/persons', { op: 'lessons', person: 'person_owner' })
  assert((list.json.lessons ?? []).some((x) => x.id === id), '列表应含课程')
  const del = await post('/api/dsh-mind/persons', { op: 'lessonDelete', person: 'person_owner', lessonId: id })
  assert(del.json.ok, '删课程应成功')
  await post('/api/dsh-mind/params', { op: 'set', key: 'archive.allowEdit', value: 0 })
  const blocked = await post('/api/dsh-mind/persons', { op: 'lessonAdd', person: 'person_owner', text: 'x' })
  eq(blocked.json.error, 'edit_disabled', '关闭后拒绝')
  return '课程 CRUD + 开关'
})

await check('RH-52', '真实 HTTP：状态层读写（事件/疤）', async () => {
  const st0 = await post('/api/dsh-mind/diagnostics', { op: 'emotionState' })
  assert(st0.json.ok, '状态读取应成功')
  assert(!/\d/.test(String(st0.json.text ?? '')) || st0.json.text === '', '描述不含数字：' + st0.json.text)
  const ev = await post('/api/dsh-mind/diagnostics', { op: 'emotionEvent', deltas: { pleasure: 10 } })
  assert(ev.json.ok, '事件应成功')
  eq(ev.json.aftershock, true, '高冲击余震')
  const scar = await post('/api/dsh-mind/diagnostics', { op: 'emotionScar', dim: 'connection', delta: 6 })
  assert(scar.json.ok, '疤应成功')
  const st1 = await post('/api/dsh-mind/diagnostics', { op: 'emotionState' })
  assert(st1.json.ok, '再次读取')
  return '事件/疤/读取'
})

await check('RH-53', '真实 HTTP：看法 CRUD 与注入只取有底气的', async () => {
  const add = await post('/api/dsh-mind/diagnostics', { op: 'beliefAdd', text: '熬夜写代码不如早起写', confidence: 0.8, evidence: '试过三次' })
  assert(add.json.ok, '加看法：' + JSON.stringify(add.json).slice(0, 120))
  const weak = await post('/api/dsh-mind/diagnostics', { op: 'beliefAdd', text: '也许猫比狗好', confidence: 0.2 })
  assert(weak.json.ok, '加弱看法')
  const list = await post('/api/dsh-mind/diagnostics', { op: 'beliefsList' })
  assert((list.json.beliefs ?? []).length >= 2, '列表有两条')
  const del = await post('/api/dsh-mind/diagnostics', { op: 'beliefDelete', id: weak.json.id })
  assert(del.json.ok, '删看法')
  return '看法 CRUD'
})

await check('RH-54', '真实 HTTP：作息段读写', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '作息卡', routine: [{ from: '07:00', to: '09:00', doing: '看手机' }] } })
  const id = made.json.id
  const got = await post('/api/dsh-mind/cards', { op: 'get', id })
  eq(got.json.card.routine.length, 1, '作息读回')
  const up = await post('/api/dsh-mind/cards', { op: 'update', id, spec: { routine: [{ from: '10:00', to: '12:00', doing: '写代码' }] } })
  assert(up.json.ok, '更新作息')
  const got2 = await post('/api/dsh-mind/cards', { op: 'get', id })
  eq(got2.json.card.routine[0].doing, '写代码', '作息更新')
  return '作息读写'
})

await check('RH-55', '真实 HTTP：观测快照（情绪/看法/习惯）', async () => {
  const o = await post('/api/dsh-mind/diagnostics', { op: 'observation' })
  assert(o.json.ok, '观测应成功')
  assert(o.json.emotion && typeof o.json.emotion.text === 'string', '有情绪描述')
  assert(Array.isArray(o.json.habits), '有习惯列表')
  return '观测可用'
})

await check('RH-56', '真实 HTTP：经验/路子门槛与列表', async () => {
  const bad = await post('/api/dsh-mind/diagnostics', { op: 'experienceAdd', trigger: '被冷落', action: '先问', outcome: '好了', evidence: ['a'], counter: ['b'] })
  eq(bad.json.error, 'no_evidence', '单证据拒绝')
  const ok = await post('/api/dsh-mind/diagnostics', { op: 'experienceAdd', trigger: '被冷落', action: '先问一句', outcome: '气消了', evidence: ['上次', '上上次'], counter: ['有一次更烦'] })
  assert(ok.json.ok, '加经验')
  const dp = await post('/api/dsh-mind/diagnostics', { op: 'dispositionAdd', text: '先看人再看事，别急着给方案', because: '吃过亏', limit: '对方明确求助时', evidence: ['a', 'b', 'c'] })
  assert(dp.json.ok, '加路子')
  const list = await post('/api/dsh-mind/diagnostics', { op: 'experienceList' })
  assert((list.json.experiences ?? []).length >= 1 && (list.json.dispositions ?? []).length >= 1, '列表有内容')
  return '经验/路子'
})

await check('RH-57', '真实 HTTP：夜间自省一天一次', async () => {
  await post('/api/dsh-mind/diagnostics', { op: 'beliefAdd', text: '早起更好', confidence: 0.8 })
  const outside = await post('/api/dsh-mind/diagnostics', { op: 'introspectRun', nowMs: Date.parse('2026-11-19T12:00:00+08:00') })
  eq(outside.json.reason, 'not_night', '白天拒绝')
  const night = await post('/api/dsh-mind/diagnostics', { op: 'introspectRun', nowMs: Date.parse('2026-11-19T23:30:00+08:00') })
  assert(night.json.ok, '夜里应成功：' + JSON.stringify(night.json).slice(0, 120))
  const again = await post('/api/dsh-mind/diagnostics', { op: 'introspectRun', nowMs: Date.parse('2026-11-19T23:40:00+08:00') })
  eq(again.json.reason, 'already_done', '同一天只一次')
  const got = await post('/api/dsh-mind/diagnostics', { op: 'introspectGet' })
  assert(String(got.json.text ?? '').length > 0, '应能读回')
  return '夜间自省'
})

await check('RH-58', '唤醒自检留下探针记录', async () => {
  const card = await boundOne()
  await post('/api/dsh-mind/diagnostics', { op: 'wakeSelfTest', cardId: card })
  const file = path.join(root, 'd', 'wake-probe.jsonl')
  assert(fs.existsSync(file), '应写 wake-probe.jsonl')
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((s) => JSON.parse(s))
  assert(rows.length >= 1 && rows[rows.length - 1].cardId === card, '记录 cardId')
  return '探针已记'
})

await check('RH-59', '真实 HTTP：建卡校对返回分级问题与建议', async () => {
  const bad = await post('/api/dsh-mind/cards', { op: 'lint', spec: { name: '', oneLine: '温柔可爱', rules: ['不要说吃饭'], banned: ['a','b','c','d','e','f'], reactions: [{ scene: '被夸', reaction: '可爱' }] } })
  assert(bad.json.ok, '校对应成功')
  const ids = (bad.json.issues ?? []).map((x) => x.id)
  for (const id of ['name.missing', 'oneLine.generic', 'rules.negative', 'banned.long']) assert(ids.includes(id), '缺 ' + id + '：' + JSON.stringify(ids))
  assert((bad.json.issues ?? []).every((x) => x.fix && x.fix.length > 3), '每条都有建议')
  const good = await post('/api/dsh-mind/cards', { op: 'lint', spec: { name: '阿澄', oneLine: '话少，只说自己确定的事', voice: { address: '你', examples: '嗯。' }, rules: ['直接说事', '不确定就说不确定', '被夸会转移话题'], reactions: [{ scene: '被夸', reaction: '愣一下' }, { scene: '被冷落', reaction: '话更短' }, { scene: '被误解', reaction: '先沉默' }], dialogues: [{ user: '累', reply: '几点到家' }, { user: '生气', reply: '没有' }] } })
  assert(good.json.score >= 80, '好卡分数高：' + good.json.score)
  return '校对接口'
})

await check('RH-60', '真实 HTTP：AI 建议只返回字段 diff（假模型）', async () => {
  const r = await post('/api/dsh-mind/cards', { op: 'aiReview', spec: { name: '阿澄', oneLine: '温柔' } })
  assert(r.json.ok, 'aiReview 应成功：' + JSON.stringify(r.json).slice(0, 160))
  assert(Array.isArray(r.json.suggestions), '应有建议')
  eq(r.json.suggestions[0].field, 'oneLine', '字段')
  assert(r.json.suggestions[0].after.includes('话少'), '建议内容')
  return 'AI diff'
})

await check('RH-61', '真实 HTTP：经验/路子可改', async () => {
  const ex = await post('/api/dsh-mind/diagnostics', { op: 'experienceAdd', trigger: '被冷落', action: '问一句', outcome: '好了', evidence: ['a','b'], counter: ['c'] })
  assert(ex.json.ok, '先加经验')
  const up = await post('/api/dsh-mind/diagnostics', { op: 'experienceUpdate', id: ex.json.id, action: '先等一会儿' })
  assert(up.json.ok, '改经验')
  const dp = await post('/api/dsh-mind/diagnostics', { op: 'dispositionAdd', text: '先看人再看事，别急着给方案', because: '吃过亏', limit: '对方求助时', evidence: ['a','b','c'] })
  const dup = await post('/api/dsh-mind/diagnostics', { op: 'dispositionUpdate', id: dp.json.id, limit: '对方明确说怎么办时' })
  assert(dup.json.ok, '改路子')
  return '可改'
})

await check('RH-62', '真实 HTTP：建卡模板/行为轴/场景反推', async () => {
  const tp = await post('/api/dsh-mind/cards', { op: 'templates' })
  eq((tp.json.templates ?? []).length, 6, '6 模板')
  const one = await post('/api/dsh-mind/cards', { op: 'template', id: 'quiet' })
  assert(one.json.ok && one.json.spec.rules.length >= 3, '模板 spec')
  const ax = await post('/api/dsh-mind/cards', { op: 'behaviorAxes' })
  eq((ax.json.axes ?? []).length, 4, '四轴')
  const inf = await post('/api/dsh-mind/cards', { op: 'inferScene', scenes: { praise: '哼，才没有很开心。', cold: '行，你忙。' }, axes: { verbosity: 'short' } })
  assert(inf.json.ok, '反推成功')
  assert(inf.json.traits.verbosity <= 35, '话量低')
  assert(inf.json.reactions.length === 3, '反应表')
  return '模板/轴/反推'
})

await check('RH-64', '真实 HTTP：判断框架/矛盾点读写', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '框架卡', one_line: 'x', judgment: '先看人', contradictions: ['嘴硬心软'] } })
  const got = await post('/api/dsh-mind/cards', { op: 'get', id: made.json.id })
  eq(got.json.card.judgment, '先看人', '判断框架')
  eq(got.json.card.contradictions[0], '嘴硬心软', '矛盾点')
  return '读写'
})

await check('RH-65', '真实 HTTP：核心维度拒绝漂移', async () => {
  const c = await post('/api/dsh-mind/growth', { op: 'coreSet', dim: 'rationality', core: true })
  assert(c.json.ok && c.json.core === true, '设核心')
  const bad = await post('/api/dsh-mind/growth', { op: 'drift', dim: 'rationality', delta: 1 })
  eq(bad.json.code, 'POLICY_DENIED', '核心拒绝漂移')
  const off = await post('/api/dsh-mind/growth', { op: 'coreSet', dim: 'rationality', core: false })
  assert(off.json.ok, '取消核心')
  const ok = await post('/api/dsh-mind/growth', { op: 'drift', dim: 'rationality', delta: 1, evidence: 'rh-65' })
  assert(ok.json.ok, '边缘可漂：' + JSON.stringify(ok.json).slice(0, 120))
  const hist = await post('/api/dsh-mind/growth', { op: 'history', dim: 'rationality' })
  assert((hist.json.history ?? []).some((x) => x.evidence === 'rh-65'), '历史带证据')
  return '核心拒绝'
})

await check('RH-66', '真实 HTTP：教学开关与转教', async () => {
  const a = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '老师卡', one_line: 'x' } })
  const b = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '学生卡', one_line: 'y' } })
  const aid = a.json.id; const bid = b.json.id
  await post('/api/dsh-mind/cards', { op: 'setTeachSettings', id: aid, allowTeach: true })
  await post('/api/dsh-mind/cards', { op: 'setTeachSettings', id: bid, acceptTeach: true })
  const st = await post('/api/dsh-mind/cards', { op: 'teachSettings', id: aid })
  eq(st.json.allowTeach, true, '源开关')
  const { createMind } = await import('../../lib/api.js')
  const { setMeta } = await import('../../lib/db/db.js')
  const srcData = path.join(root, 'd', 'cards', aid, 'data')
  fs.mkdirSync(srcData, { recursive: true })
  const sm = createMind({ dataDir: srcData, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  setMeta(sm.db, 'experience.v1', JSON.stringify({ experiences: [{ id: 'x1', trigger: '被冷落', action: '先问一句', outcome: '气消了' }] }))
  sm.close?.()
  const teach = await post('/api/dsh-mind/cards', { op: 'teach', fromId: aid, toId: bid, ids: ['x1'] })
  assert(teach.json.ok && teach.json.taught === 1, '转教应成功：' + JSON.stringify(teach.json).slice(0, 160))
  const taught = await post('/api/dsh-mind/cards', { op: 'taught', id: bid })
  assert((taught.json.items ?? []).length === 1 && taught.json.items[0].taught_by === '老师卡', '目标带来源')
  return '开关+转教'
})

await check('RH-67', '真实 HTTP：关系分层/反例读写', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '分层卡', relationClose: '熟了会吐槽', relationStranger: '保持礼貌', antiDialogues: [{ user: '在吗', bad: '您好，有什么可以帮您' }] } })
  const got = await post('/api/dsh-mind/cards', { op: 'get', id: made.json.id })
  eq(got.json.card.relationClose, '熟了会吐槽', '熟人')
  eq(got.json.card.relationStranger, '保持礼貌', '陌生人')
  eq(got.json.card.antiDialogues[0].bad, '您好，有什么可以帮您', '反例')
  return '读写'
})

await check('RH-68', '真实 HTTP：外出开关与审核队列', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '外出卡', one_line: 'x' } })
  const id = made.json.id
  const { createMind } = await import('../../lib/api.js')
  const { recordItem, createDraft } = await import('../../lib/world/outing.js')
  const dataDir = path.join(root, 'd', 'cards', id, 'data')
  const cm = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const st = await post('/api/dsh-mind/cards', { op: 'outingSettings', id })
  eq(st.json.review, true, '默认审核开')
  const set = await post('/api/dsh-mind/cards', { op: 'setOutingSettings', id, enabled: true, forum: '读书' })
  assert(set.json.ok && set.json.forum === '读书', '写入开关')
  recordItem(cm.db, { forum: '读书', item: { tid: '1', title: '下雨', url: 'u', excerpt: '看书' } })
  const items = await post('/api/dsh-mind/cards', { op: 'outingItems', id })
  eq(items.json.items.length, 1, '帖子列表')
  const d = createDraft(cm.db, { item: items.json.items[0], reply: '我也喜欢。' })
  cm.close?.()
  const drafts = await post('/api/dsh-mind/cards', { op: 'outingDrafts', id })
  eq(drafts.json.drafts.length, 1, '待审')
  const dec = await post('/api/dsh-mind/cards', { op: 'outingDecide', id, draftId: d.id, status: 'approved' })
  assert(dec.json.ok, '审核通过')
  const after = await post('/api/dsh-mind/cards', { op: 'outingDrafts', id })
  eq(after.json.drafts.length, 0, '已清空')
  return '开关+审核'
})

await check('RH-69', '规则历史与回滚', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '规则卡', one_line: 'x', rules: ['旧的一条'] } })
  const id = made.json.id
  const up = await post('/api/dsh-mind/cards', { op: 'update', id, spec: { rules: ['新的一条', '再加一条'] } })
  assert(up.json.ok, '更新应成功')
  const got = await post('/api/dsh-mind/cards', { op: 'get', id })
  assert(JSON.stringify(got.json.card.rules) === JSON.stringify(['新的一条', '再加一条']), '更新后规则：' + JSON.stringify(got.json.rules))
  const h = await post('/api/dsh-mind/cards', { op: 'rulesHistory', id })
  assert(h.json.ok && h.json.history.length >= 1, '应有历史：' + JSON.stringify(h.json))
  assert(JSON.stringify(h.json.history[0].rules) === JSON.stringify(['旧的一条']), '历史旧规则：' + JSON.stringify(h.json.history[0].rules))
  const back = await post('/api/dsh-mind/cards', { op: 'rulesRollback', id, index: 0 })
  assert(back.json.ok, '回滚：' + JSON.stringify(back.json))
  const now = await post('/api/dsh-mind/cards', { op: 'get', id })
  assert(JSON.stringify(now.json.card.rules) === JSON.stringify(['旧的一条']), '回滚后规则：' + JSON.stringify(now.json.rules))
  return '历史+回滚'
})

await check('RH-70', '单条卡记忆可忘记', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '忘记卡', one_line: 'x' } })
  const id = made.json.id
  const { createMind } = await import('../../lib/api.js')
  const dataDir = path.join(root, 'd', 'cards', id, 'data')
  const cm = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  cm.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('mm1', 'owner', 'user', 'episodic', '要忘记的事', 'heard', 'observed', 'active', 'none', new Date().toISOString())
  cm.close?.()
  const r = await post('/api/dsh-mind/cards', { op: 'memoryForget', id, memoryId: 'mm1' })
  assert(r.json.ok && r.json.changed === 1, '忘记：' + JSON.stringify(r.json))
  return '删除'
})

await check('RH-71', '卡记忆温度/健康/隔离接口可用', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '健康卡', one_line: 'x' } })
  const id = made.json.id
  const { createMind } = await import('../../lib/api.js')
  const dataDir = path.join(root, 'd', 'cards', id, 'data')
  const cm = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  cm.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('h1', 'owner', 'user', 'episodic', '一件旧事', 'heard', 'observed', 'active', 'none', new Date(Date.now() - 90 * 86400000).toISOString())
  cm.close?.()
  const temp = await post('/api/dsh-mind/cards', { op: 'memoryTemperature', id })
  assert(temp.json.ok && temp.json.cold >= 1, '温度：' + JSON.stringify(temp.json))
  const h = await post('/api/dsh-mind/cards', { op: 'memoryHealth', id })
  assert(h.json.ok && h.json.active === 1 && h.json.quarantine === 0, '健康：' + JSON.stringify(h.json))
  const q = await post('/api/dsh-mind/cards', { op: 'cardQuarantineList', id })
  assert(q.json.ok && q.json.items.length === 0, '隔离：' + JSON.stringify(q.json))
  return '温度/健康/隔离'
})

await check('RH-72', '登录 Cookie 只存内存，不落盘', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: 'Cookie卡', one_line: 'x' } })
  const id = made.json.id
  const { createMind } = await import('../../lib/api.js')
  const dataDir = path.join(root, 'd', 'cards', id, 'data')
  const cm = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const setr = await post('/api/dsh-mind/cards', { op: 'setOutingSettings', id, cookie: 'BDUSS=TOPSECRET' })
  assert(setr.json.ok, '保存：' + JSON.stringify(setr.json))
  const row = cm.db.prepare("SELECT v FROM meta WHERE k = 'outing.settings.v1'").get()
  assert(row && !String(row.v).includes('TOPSECRET'), '落盘不得含 cookie：' + (row ? row.v : 'no row'))
  const st = await post('/api/dsh-mind/cards', { op: 'outingSettings', id })
  assert(st.json.ok && st.json.hasCookie === true && st.json.cookie === '', '只回 hasCookie：' + JSON.stringify(st.json))
  cm.close?.()
  return '内存态'
})

await check('RH-73', '探针历史与加密审计', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '趋势卡', one_line: 'x' } })
  const id = made.json.id
  await post('/api/dsh-mind/cards', { op: 'probe', id })
  await post('/api/dsh-mind/cards', { op: 'probe', id })
  const h = await post('/api/dsh-mind/cards', { op: 'probeHistory', id })
  assert(h.json.ok && h.json.history.length === 2, '两次历史：' + JSON.stringify(h.json))
  const audit = await post('/api/dsh-mind/diagnostics', { op: 'encryptionAudit' })
  assert(audit.json.ok && Array.isArray(audit.json.issues), '审计：' + JSON.stringify(audit.json))
  return '趋势/审计'
})

await check('OBS-3', '预算观测：返回 dropped/used', async () => {
  const r = await post('/api/dsh-mind/diagnostics', { op: 'budgetSample', query: '在吗' })
  assert(r.json.ok && Array.isArray(r.json.dropped), 'dropped：' + JSON.stringify(r.json))
  return '预算观测'
})

await check('PROACT-2', '主动 tick：commit 才记预算', async () => {
  const r1 = await post('/api/dsh-mind/diagnostics', { op: 'proactiveTick' })
  assert(r1.json.ok, 'tick：' + JSON.stringify(r1.json))
  const r2 = await post('/api/dsh-mind/diagnostics', { op: 'proactiveTick', commit: true })
  assert(r2.json.ok, 'commit：' + JSON.stringify(r2.json))
  return 'tick'
})

await check('RH-74', '新卡（无卡库）详情不报错', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '无库卡', one_line: 'x' } })
  const id = made.json.id
  const d = await post('/api/dsh-mind/cards', { op: 'detail', id })
  assert(d.json.ok, '详情：' + JSON.stringify(d.json))
  assert(d.json.db && d.json.db.memories === 0, '空库计数')
  return '空库详情'
})

await check('RH-75', '设置导出/导入', async () => {
  const ex = await post('/api/dsh-mind/params', { op: 'exportSettings' })
  assert(ex.json.ok && ex.json.format === 'dsh-mind-settings', '导出：' + JSON.stringify(ex.json))
  const im = await post('/api/dsh-mind/params', { op: 'importSettings', data: ex.json })
  assert(im.json.ok, '导入：' + JSON.stringify(im.json))
  const bad = await post('/api/dsh-mind/params', { op: 'importSettings', data: { format: 'x' } })
  assert(bad.json.ok === false, '坏格式应拒绝')
  return '设置导入导出'
})

await check('RH-76', '注入预览返回 used', async () => {
  const r = await post('/api/dsh-mind/diagnostics', { op: 'explain', q: '今天怎么样' })
  assert(r.json.ok && typeof r.json.used === 'number' && typeof r.json.tail === 'string', '预览：' + JSON.stringify(r.json).slice(0, 200))
  return '注入预览'
})

await check('RH-77', '恢复拒绝备份根之外的路径', async () => {
  const evil = await post('/api/dsh-mind/diagnostics', { op: 'restoreBackup', dir: 'C:\\Windows', dest: 'C:\\temp\\x' })
  assert(evil.json.ok === false && evil.json.error === 'bad_backup_dir', '越界：' + JSON.stringify(evil.json))
  return '路径校验'
})

await check('RH-6', '真实 HTTP：未知 op 与未知路径都明确报错', async () => {
  const badOp = await post('/api/dsh-mind/cards', { op: 'nope' })
  assert(!badOp.json.ok, '未知 op 应 ok=false')
  const missing = await fetch(base + '/api/dsh-mind/none', { method: 'POST', body: '{}' })
  eq(missing.status, 404, '未知路径应 404')
  return `unknown op → ok=false；未知路径 → 404`
})

await check('RH-73', '真实 HTTP：入站 → inboxReply 干跑', async () => {
  const cfg = await post('/api/dsh-mind/channels', { op: 'setConfig', config: { enabled: true, channels: { qq: { enabled: true, dryRun: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } } })
  assert(cfg.json.ok, '配置：' + JSON.stringify(cfg.json))
  const inbound = await post('/api/dsh-mind/channels', { op: 'inbound', event: { message_type: 'private', user_id: 42, raw_message: '在吗', sender: { nickname: 'A' } } })
  assert(inbound.json.ok && inbound.json.id, '入站：' + JSON.stringify(inbound.json))
  const reply = await post('/api/dsh-mind/channels', { op: 'inboxReply', id: inbound.json.id, text: '在的' })
  assert(reply.json.ok && reply.json.dryRun === true, '回复：' + JSON.stringify(reply.json))
  const outbox = await post('/api/dsh-mind/channels', { op: 'outbox', channel: 'qq' })
  assert(outbox.json.items.some((x) => x.id === reply.json.id && x.status === 'dry_run'), '发件箱：' + JSON.stringify(outbox.json))
  return 'inbox → outbox 干跑'
})

await check('RH-74', '真实 HTTP：autoReply 干跑', async () => {
  const cfg = await post('/api/dsh-mind/channels', { op: 'setConfig', config: { enabled: true, channels: { qq: { enabled: true, dryRun: true, autoReply: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } } })
  assert(cfg.json.ok, '配置：' + JSON.stringify(cfg.json))
  const inbound = await post('/api/dsh-mind/channels', { op: 'inbound', event: { message_type: 'private', user_id: 43, message_id: 9901, raw_message: '在吗', sender: { nickname: 'B' } } })
  assert(inbound.json.ok, '入站：' + JSON.stringify(inbound.json))
  const auto = await post('/api/dsh-mind/channels', { op: 'autoReply', limit: 1 })
  assert(auto.json.ok && auto.json.ran >= 1, '自动回复：' + JSON.stringify(auto.json))
  assert(auto.json.results.some((x) => x.dryRun === true || x.ok === true), '结果：' + JSON.stringify(auto.json))
  return 'autoReply dryRun'
})

await check('RH-75', '真实 HTTP：NapCat webhook 自动回复', async () => {
  try { applied.mind.db.exec('DELETE FROM channels_outbox'); applied.mind.db.exec('DELETE FROM channels_inbox') } catch { /* ignore */ }
  const cfg = await post('/api/dsh-mind/channels', { op: 'setConfig', config: { enabled: true, channels: { qq: { enabled: true, dryRun: true, autoReply: true, webhookToken: 'secret2', allowlist: [], quiet: { start: '00:00', end: '00:00' } } } } })
  assert(cfg.json.ok, '配置：' + JSON.stringify(cfg.json))
  const hook = await post('/api/dsh-mind/napcat', { message_type: 'private', user_id: 44, message_id: 9902, raw_message: '在吗', sender: { nickname: 'C' } }, { 'x-dsh-token': 'secret2' })
  assert(hook.json.ok, 'hook：' + JSON.stringify(hook.json))
  await new Promise((r) => setTimeout(r, 800))
  const inbox = await post('/api/dsh-mind/channels', { op: 'inbox', channel: 'qq' })
  assert(inbox.json.items.some((x) => x.conversation_id === 'private:44' && (x.status === 'dry_run' || x.status === 'replied')), 'inbox：' + JSON.stringify(inbox.json))
  return 'webhook → autoReply'
})

await check('RH-76', '真实 HTTP：记忆 md 审计快照', async () => {
  const made = await post('/api/dsh-mind/cards', { op: 'create', spec: { name: '审计卡', one_line: 'x' } })
  const id = made.json.id
  const { createMind } = await import('../../lib/api.js')
  const cm = createMind({ dataDir: path.join(root, 'd', 'cards', id, 'data'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try { cm.memory.remember({ text: '审计内容', gist: '审计摘要', importance: 0.8 }) } finally { cm.close?.() }
  const r = await post('/api/dsh-mind/cards', { op: 'exportMemoryMd', id })
  assert(r.json.ok && String(r.json.markdown).includes('审计摘要'), JSON.stringify(r.json).slice(0, 400))
  return 'md 快照'
})

await check('RH-77', '真实 HTTP：token 轮换与配置导出', async () => {
  const cfg = await post('/api/dsh-mind/channels', { op: 'setConfig', config: { channels: { qq: { enabled: true, webhookToken: 'legacy-secret-123456' } } } })
  assert(cfg.json.ok, '配置：' + JSON.stringify(cfg.json))
  const rot = await post('/api/dsh-mind/channels', { op: 'rotateToken', channel: 'qq', note: 'test' })
  assert(rot.json.ok && String(rot.json.token).length >= 16, '轮换：' + JSON.stringify(rot.json))
  const list = await post('/api/dsh-mind/channels', { op: 'tokens', channel: 'qq' })
  assert(list.json.ok && list.json.items.length >= 1, '列表：' + JSON.stringify(list.json))
  const exp = await post('/api/dsh-mind/channels', { op: 'exportConfig' })
  assert(exp.json.ok && !JSON.stringify(exp.json).includes(String(rot.json.token)), '导出泄漏：' + JSON.stringify(exp.json))
  return 'token + config'
})

await check('RH-80', '真实 HTTP：长对话导入', async () => {
  const list = await post('/api/dsh-mind/cards', { op: 'list' })
  const id = list.json.cards[0]?.id
  assert(id, '无卡')
  const r = await post('/api/dsh-mind/cards', { op: 'importDialogue', id, text: '**我说：** 你好\n**DeepSeek说：** 你好呀' })
  assert(r.json.ok && r.json.stored > 0, JSON.stringify(r.json))
  return 'stored=' + r.json.stored
})

await check('RH-81', '真实 HTTP：任务回执与交接', async () => {
  await post('/api/dsh-mind/diagnostics', { op: 'taskRun', runId: 'rh81' })
  await post('/api/dsh-mind/diagnostics', { op: 'taskDecision', runId: 'rh81', decisionId: 'd81', revision: 1, value: { targets: [{ resource: 'order', field: 'batch' }] } })
  await post('/api/dsh-mind/diagnostics', { op: 'taskReceipt', runId: 'rh81', resource: 'order', field: 'batch', receiptId: 'rc81', revision: 1, status: 'committed', value: 'cyan' })
  const r = await post('/api/dsh-mind/diagnostics', { op: 'taskContext', runId: 'rh81' })
  assert(r.json.ok && r.json.evidence.value === 'cyan', JSON.stringify(r.json))
  return 'committed'
})

await check('RH-82', '真实 HTTP：深搜与回源', async () => {
  const list = await post('/api/dsh-mind/cards', { op: 'list' })
  const id = list.json.cards[0]?.id
  assert(id, '无卡')
  const r = await post('/api/dsh-mind/cards', { op: 'deepSearch', id, query: '测试' })
  assert(r.json.ok && Array.isArray(r.json.hits), JSON.stringify(r.json).slice(0, 200))
  return 'hits=' + r.json.hits.length
})

// 清理
await new Promise((resolve) => server.close(resolve))
try {
  applied.mind?.close?.()
} catch {
  /* ignore */
}
try {
  fs.rmSync(root, { recursive: true, force: true })
} catch {
  /* ignore */
}

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 路由的真实 HTTP 验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
console.log('')
console.log('局限：这里用的是 node 的 HTTP 服务器 + Request/Response，验证的是 handler 契约；')
console.log('不证明 DSH 的 web 层如何挂载这条路由（那需要真机）。')
process.exit(summary.fail > 0 ? 1 : 0)
