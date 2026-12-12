#!/usr/bin/env node
/**
 * 卡模式接线验收（W 系列）：验证 `agent/created` → 领卡 → 在 **agent 作用域**注册工具与人格段，
 * 以及「卡用完了什么都不注册」（B 方案）。
 *
 * 用法：node test/accept/cards-wiring.mjs
 *
 * 说明：这里用**假 ctx**（记录式）而不是真实宿主，因为要精确断言"注册发生在哪个作用域"。
 * 真实宿主下的挂载由 host-mount / real-session 覆盖。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const plugin = await import('../../lib/index.js')
import { makeSeedCards } from './fixtures/seed-cards.mjs'
const SEED_DIR = makeSeedCards(fs.mkdtempSync(path.join(os.tmpdir(), 'wiring-seed-')))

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

/** 一个记录式的假 cordis ctx：能注册 on/effect，服务通过 get 取 */
function makeCtx() {
  const handlers = new Map()
  const disposers = []
  const services = {}
  const commands = new Map()
  const routes = new Map()
  return {
    services,
    commands,
    routes,
    handlers,
    ctx: {
      get: (name) => {
        if (name === 'commands') return { register: (def) => { commands.set(def.name, def); return () => {} } }
        if (name === 'connection') return { fetch: { register: (def) => { routes.set(def.path, def); return () => {} } } }
        return services[name]
      },
      on: (event, fn) => {
        handlers.set(event, fn)
        return () => handlers.delete(event)
      },
      effect: (executor) => {
        const it = typeof executor === 'function' ? executor() : null
        if (it && typeof it[Symbol.iterator] === 'function') {
          for (const d of it) disposers.push(d)
        } else if (typeof it === 'function') disposers.push(it)
        return () => {}
      },
      set: () => {},
    },
    disposeAll() {
      for (const d of disposers.splice(0)) {
        try {
          if (typeof d === 'function') d()
        } catch {
          /* ignore */
        }
      }
    },
  }
}

/** 一个记录式的假 agent 作用域 */
function makeAgentCtx() {
  const tools = []
  const defs = []
  const sections = []
  return {
    tools,
    defs,
    sections,
    ctx: {
      get: (name) => {
        if (name === 'tools') return {
          register: (def) => {
            tools.push(def.name)
            defs.push(def)
            return () => {}
          },
        }
        if (name === 'systemPrompt') return {
          getSectionOrder: () => 0,
          section: (s) => {
            sections.push({ name: s.name, order: s.order, text: s.text })
            return () => {}
          },
        }
        return undefined
      },
      on: () => () => {},
      effect: () => () => {},
    },
  }
}

let env
function fresh() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-wire-'))
  return {
    root,
    cleanup() {
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

await check('W1', '卡模式默认开启，并从测试 fixture 播种三张', async () => {
  env = fresh()
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'data'),
    keystore: path.join(env.root, 'keys'),
    // 绝不能写真实 profile：所有用例都必须显式给临时 patch 路径
    cards: { profilePatch: path.join(env.root, 'patch-w1.yml'), seedDir: SEED_DIR },
  })
  fake.disposeAll()
  out.mind?.close?.()
  const cards = out.mounted.cards
  assert(cards, 'mounted.cards 应存在')
  assert(cards.enabled, `卡模式应开启：${JSON.stringify(cards)}`)
  eq(cards.total, 3, '应播种 3 张')
  eq(cards.bound, 0, '初始未绑定')
  return `enabled / 共 ${cards.total} 张 / 未绑定 ${cards.free}`
})

await check('W2', 'Host 级不再注册工具与人格段（改为 per-agent）', async () => {
  const fake = makeCtx()
  const hostTools = []
  const hostSections = []
  fake.services.tools = { register: (d) => { hostTools.push(d.name); return () => {} } }
  fake.services.systemPrompt = { getSectionOrder: () => 0, section: (s) => { hostSections.push(s.name); return () => {} } }
  const out = await plugin.apply(fake.ctx, { dataDir: path.join(env.root, 'd2'), keystore: path.join(env.root, 'k2'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-2.yml'), autoClaim: true } })
  fake.disposeAll()
  out.mind?.close?.()
  eq(hostTools.length, 0, `Host 级不应注册工具，实际 ${hostTools.join(',')}`)
  eq(hostSections.length, 0, `Host 级不应注册人格段，实际 ${hostSections.join(',')}`)
  return 'Host 级 0 工具 / 0 段'
})

await check('W3', '新会话 → 领到一张卡，工具与人格段注册在 agent 作用域', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, { dataDir: path.join(env.root, 'd3'), keystore: path.join(env.root, 'k3'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-3.yml'), autoClaim: true } })
  const onCreated = fake.handlers.get('agent/created')
  assert(typeof onCreated === 'function', '应监听 agent/created')
  const a1 = makeAgentCtx()
  onCreated({ agent: { id: 'sess-1', ctx: a1.ctx } })
  eq(a1.tools.length, 13, `应注册 13 个工具（9 记忆 + 2 卡 + 1 学习 + 1 token），实际 ${a1.tools.length}`)
  eq(a1.sections.length, 2, `应注册 2 段（人格前缀 + 动态尾部），实际 ${a1.sections.length}`)
  const prefixSec = a1.sections.find((s) => s.name === plugin.SECTIONS.prefix)
  const tailSec = a1.sections.find((s) => s.name === plugin.SECTIONS.tail)
  assert(prefixSec && tailSec, '应有前缀与尾部两个段')
  assert(String(prefixSec.text).includes('【我是谁】'), `人格段应含卡片内容：${String(prefixSec.text).slice(0, 80)}`)
  eq(out.mounted.cards.bound, 1, 'mounted 计数')
  fake.disposeAll()
  out.mind?.close?.()
  return `${a1.tools.length} 工具 / 2 段（前缀含「${String(prefixSec.text).slice(3, 15)}…」）`
})

await check('W4', '不同会话拿到不同的卡（一卡一会话）', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, { dataDir: path.join(env.root, 'd4'), keystore: path.join(env.root, 'k4'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-4.yml'), autoClaim: true } })
  const onCreated = fake.handlers.get('agent/created')
  const agents = ['s1', 's2', 's3'].map((id) => ({ id, a: makeAgentCtx() }))
  for (const { id, a } of agents) onCreated({ agent: { id, ctx: a.ctx } })
  const texts = agents.map(({ a }) => {
    const sec = a.sections.find((s) => s.name === plugin.SECTIONS.prefix)
    return String(sec?.text ?? '')
  })
  eq(new Set(texts).size, 3, `三个人格段应互不相同`)
  const names = texts.map((t) => ['小樱', '小澄', '知世'].find((n) => t.includes(`我是${n}`)) ?? '未知')
  eq(new Set(names).size, 3, `应分到三张不同的卡，实际 ${names.join(' / ')}`)
  fake.disposeAll()
  out.mind?.close?.()
  return names.join(' / ')
})

await check('W5', '卡用完了：第四个会话什么都不注册（B 方案）', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, { dataDir: path.join(env.root, 'd5'), keystore: path.join(env.root, 'k5'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-5.yml'), autoClaim: true } })
  const onCreated = fake.handlers.get('agent/created')
  for (const id of ['a', 'b', 'c']) onCreated({ agent: { id, ctx: makeAgentCtx().ctx } })
  const d = makeAgentCtx()
  onCreated({ agent: { id: 'd', ctx: d.ctx } })
  eq(d.tools.length, 0, `没有卡时不应注册工具，实际 ${d.tools.length}`)
  eq(d.sections.length, 0, '没有卡时不应注册人格段')
  eq(out.mounted.cards.skipped, 1, '应记一次跳过')
  fake.disposeAll()
  out.mind?.close?.()
  return `第四个会话：0 工具 / 0 段；skipped=1`
})

await check('W6', '同一会话重复触发：不重复注册', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, { dataDir: path.join(env.root, 'd6'), keystore: path.join(env.root, 'k6'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-6.yml'), autoClaim: true } })
  const onCreated = fake.handlers.get('agent/created')
  const a = makeAgentCtx()
  onCreated({ agent: { id: 'same', ctx: a.ctx } })
  const toolsAfterFirst = a.tools.length
  onCreated({ agent: { id: 'same', ctx: a.ctx } })
  eq(a.tools.length, toolsAfterFirst, `重复触发不应再注册，实际从 ${toolsAfterFirst} 变成 ${a.tools.length}`)
  eq(out.mounted.cards.bound, 1, '仍只有一张卡')
  fake.disposeAll()
  out.mind?.close?.()
  return `重复触发后工具数仍是 ${toolsAfterFirst}`
})

await check('W7', '关闭卡模式 → 回到 Host 级单一记忆', async () => {
  const fake = makeCtx()
  const hostTools = []
  const hostSections = []
  fake.services.tools = { register: (d) => { hostTools.push(d.name); return () => {} } }
  fake.services.systemPrompt = { getSectionOrder: () => 0, section: (s) => { hostSections.push(s.name); return () => {} } }
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd7'),
    keystore: path.join(env.root, 'k7'),
    cards: { seedDir: SEED_DIR, enabled: false },
  })
  fake.disposeAll()
  out.mind?.close?.()
  eq(hostTools.length, 11, `应回到 Host 级 11 个工具，实际 ${hostTools.length}`)
  eq(hostSections.length, 2, `应回到 Host 级 2 个段，实际 ${hostSections.length}`)
  return `cards.enabled=false → Host 级 ${hostTools.length} 工具 / ${hostSections.length} 段`
})

await check('W8', 'mind_card_create 造卡：落库、未绑定、可预览', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, { dataDir: path.join(env.root, 'd8'), keystore: path.join(env.root, 'k8'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-8.yml'), autoClaim: true } })
  const onCreated = fake.handlers.get('agent/created')
  const a = makeAgentCtx()
  onCreated({ agent: { id: 'maker', ctx: a.ctx } })
  const createTool = a.defs.find((d) => d.name === 'mind_card_create')
  assert(createTool, '应注册 mind_card_create')
  const res = await createTool.execute({
    name: '阿岚',
    one_line: '话不多，但答得准。',
    form: '你',
    age: '20 岁',
    warmth: 45, rationality: 85, initiative: 40, humor: 30, patience: 70, verbosity: 25,
    rules: ['不主动起话题，但会接。'],
    self_voice: '我', address: '你', sentence_length: '短',
    banned: ['啦'], likes: ['黑咖啡'], dislikes: ['寒暄'],
    relation_you: '朋友（认识三年）',
  }, {})
  assert(res.ok, '造卡应成功：' + res.text)
  const data = JSON.parse(res.text)
  assert(data.id, '应返回卡 id')
  assert(data.preview.includes('warmth:45'), '预览应含六维：' + data.preview)
  // mounted.cards 是 apply 时的快照，不会随新建变化；用列表工具核对真实状态
  const listTool = a.defs.find((d) => d.name === 'mind_card_list')
  const listed = JSON.parse((await listTool.execute({}, {})).text)
  assert(listed.cards.length >= 4, '库内应至少 4 张，实际 ' + listed.cards.length)
  fake.disposeAll()
  out.mind?.close?.()
  return `新建「${data.name}」brief ${data.briefChars} 字；库内共 ${listed.cards.length} 张`
})

await check('W9', 'mind_card_list 能看到新卡，且未绑定', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, { dataDir: path.join(env.root, 'd8'), keystore: path.join(env.root, 'k8'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-8.yml'), autoClaim: true } })
  const onCreated = fake.handlers.get('agent/created')
  const a = makeAgentCtx()
  onCreated({ agent: { id: 'maker2', ctx: a.ctx } })
  const listTool = a.defs.find((d) => d.name === 'mind_card_list')
  assert(listTool, '应注册 mind_card_list')
  const res = await listTool.execute({}, {})
  assert(res.ok, '列表应成功：' + res.text)
  const data = JSON.parse(res.text)
  const alan = data.cards.find((c) => c.name === '阿岚')
  assert(alan, '列表里应能看到「阿岚」：' + JSON.stringify(data.cards.map((c) => c.name)))
  eq(alan.bound, false, '新卡应未绑定')
  fake.disposeAll()
  out.mind?.close?.()
  return `列表 ${data.cards.length} 张（阿岚 未绑定）`
})

await check('W10', '默认不自动领卡（只有选中的模式才领）', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd10'),
    keystore: path.join(env.root, 'k10'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-10.yml') },
  })
  const onCreated = fake.handlers.get('agent/created')
  const a = makeAgentCtx()
  onCreated({ agent: { id: 'sess-plain', ctx: a.ctx } })
  eq(a.tools.length, 0, `无 cardId 时不应领卡，实际注册 ${a.tools.length} 个工具`)
  eq(out.mounted.cards.bound, 0, '不应有绑定')
  fake.disposeAll()
  out.mind?.close?.()
  return '无 cardId + 未开 autoClaim → 0 工具 / 0 绑定'
})

await check('W11', '模式实例用自己那张卡的目录，不碰全局库', async () => {
  const root = path.join(env.root, 'd11')
  // 先播种（host 级实例只做管理）
  const seedRun = await plugin.apply(makeCtx().ctx, {
    dataDir: root, keystore: path.join(env.root, 'k11'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-11.yml') },
  })
  seedRun.mind?.close?.()
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const card = lib.freeCards()[0]
  assert(card, '应有空闲卡')
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    keystore: path.join(env.root, 'k11'),
    cards: { seedDir: SEED_DIR, root, cardId: card.id, profilePatch: path.join(env.root, 'patch-11.yml') },
  })
  const expectDir = lib.dataDirOf(card.id)
  eq(path.resolve(out.mind.dataDir), path.resolve(expectDir), '模式实例的数据目录应指向那张卡')
  const onCreated = fake.handlers.get('agent/created')
  const a = makeAgentCtx()
  onCreated({ agent: { id: 'mode-sess', ctx: a.ctx } })
  eq(a.tools.length, 13, `模式会话应拿到 13 个工具，实际 ${a.tools.length}`)
  const bound = lib.forSession('mode-sess')
  eq(bound?.id, card.id, '应绑定到指定那张卡')
  fake.disposeAll()
  out.mind?.close?.()
  return `${card.name} → ${path.basename(path.dirname(expectDir))}/data；11 工具`
})

await check('W12', '两个模式实例并存：不抢写锁', async () => {
  const root = path.join(env.root, 'd12')
  const seedRun = await plugin.apply(makeCtx().ctx, {
    dataDir: root, keystore: path.join(env.root, 'k12'), cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-12.yml') },
  })
  seedRun.mind?.close?.()
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const [c1, c2] = lib.freeCards()
  assert(c1 && c2, '应有两张空闲卡')
  const f1 = makeCtx()
  const f2 = makeCtx()
  const o1 = await plugin.apply(f1.ctx, { keystore: path.join(env.root, 'k12'), cards: { seedDir: SEED_DIR, root, cardId: c1.id, profilePatch: path.join(env.root, 'patch-12.yml') } })
  const o2 = await plugin.apply(f2.ctx, { keystore: path.join(env.root, 'k12'), cards: { seedDir: SEED_DIR, root, cardId: c2.id, profilePatch: path.join(env.root, 'patch-12.yml') } })
  assert(o1.mind && o2.mind, '两个实例都应成功挂载')
  assert(path.resolve(o1.mind.dataDir) !== path.resolve(o2.mind.dataDir), '数据目录应不同')
  f1.disposeAll(); f2.disposeAll()
  o1.mind?.close?.(); o2.mind?.close?.()
  return `${c1.name} 与 ${c2.name} 并存，目录不同`
})

await check('W13', '/card 命令：list 与 new 可用', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd13'),
    keystore: path.join(env.root, 'k13'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-13.yml') },
  })
  const cmd = fake.commands.get('card')
  assert(cmd, '/card 应被注册')
  eq(out.mounted.cards.command, true, 'mounted.cards.command 应为 true')
  const list = cmd.handler({ args: 'list' })
  eq(list.kind, 'success', 'list 应成功')
  assert(list.text.includes('人物卡'), 'list 文本应含"人物卡"')
  const made = cmd.handler({ args: 'new {"name":"阿岚","one_line":"话不多"}' })
  eq(made.kind, 'success', 'new 应成功：' + made.text)
  const after = cmd.handler({ args: 'list' })
  assert(after.text.includes('阿岚'), '新建后列表应含阿岚')
  const bad = cmd.handler({ args: 'new {oops' })
  eq(bad.kind, 'error', '坏 JSON 应报错')
  fake.disposeAll()
  out.mind?.close?.()
  return `list/new/坏 JSON 均正确；新建后共 ${(after.text.match(/人物卡 (\d+) 张/) || [])[1]} 张`
})

await check('W14', 'HTTP 路由：cards(list/create) 与 params 可用', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd14'),
    keystore: path.join(env.root, 'k14'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-14.yml') },
  })
  eq(out.mounted.cards.routes, 18, `应注册 18 条路由，实际 ${out.mounted.cards.routes}`)
  assert(fake.routes.has('/api/dsh-mind/cards'), '应有 cards 路由')
  assert(fake.routes.has('/api/dsh-mind/params'), '应有 params 路由')
  const req = (obj) => ({ json: async () => obj })
  const list = await (await fake.routes.get('/api/dsh-mind/cards').fetch(req({ op: 'list' }))).json()
  assert(list.ok, 'list 应成功')
  eq(list.cards.length, 3, '初始应有 3 张卡')
  const made = await (await fake.routes.get('/api/dsh-mind/cards').fetch(req({ op: 'create', spec: { name: '阿岚', one_line: '话不多' } }))).json()
  assert(made.ok, 'create 应成功：' + JSON.stringify(made))
  const after = await (await fake.routes.get('/api/dsh-mind/cards').fetch(req({ op: 'list' }))).json()
  eq(after.cards.length, 4, '新建后应有 4 张')
  const params = await (await fake.routes.get('/api/dsh-mind/params').fetch(req({}))).json()
  assert(params.ok, 'params 应成功')
  assert(/^v1-[0-9a-f]{8}$/.test(params.versions.algorithmVersion), '应带算法版本')
  eq(params.scoring.threshold, 0.3, '门槛 0.3')
  eq(params.presence.wakeWindow[0], 720, '默认时段起点 12:00')
  fake.disposeAll()
  out.mind?.close?.()
  return `18 条路由；list 3→4；params 含版本与阈值`
})

await check('W15', '字段契约：客户端读取的字段在 Host 响应里都齐全', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd15'),
    keystore: path.join(env.root, 'k15'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-15.yml') },
  })
  const req = (obj) => ({ json: async () => obj })
  const list = await (await fake.routes.get('/api/dsh-mind/cards').fetch(req({ op: 'list' }))).json()
  const card = list.cards[0]
  for (const k of ['id', 'name', 'chars', 'bound']) assert(k in card, `卡片缺字段 ${k}`)
  for (const k of ['total', 'free', 'bound']) assert(k in list.stats, `stats 缺字段 ${k}`)
  const params = await (await fake.routes.get('/api/dsh-mind/params').fetch(req({}))).json()
  for (const k of ['algorithmVersion', 'configVersion']) assert(k in params.versions, `versions 缺 ${k}`)
  for (const k of ['threshold', 'weights', 'components']) assert(k in params.scoring, `scoring 缺 ${k}`)
  for (const k of ['wakeWindow', 'minGapMs', 'hotWindowMs', 'dailyDefault', 'weeklyDefault', 'energy']) {
    assert(k in params.presence, `presence 缺 ${k}`)
  }
  assert(Array.isArray(params.warnings), 'warnings 应为数组')
  assert(Array.isArray(params.sources), 'sources 应为数组')
  assert('threshold' in params.presence.energy, 'energy 缺 threshold')
  fake.disposeAll()
  out.mind?.close?.()
  return '卡片 4 字段 / stats 3 / versions 2 / scoring 3 / presence 6 / energy.threshold 全部齐全'
})

await check('W16', 'CRUD：get / update / delete / release / 已绑定拒删', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd16'),
    keystore: path.join(env.root, 'k16'),
    // 这条用例要验"绑定后拒删"，所以显式开自动领卡（默认是模式专属才领）
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-16.yml'), autoClaim: true },
  })
  const req = (o) => ({ json: async () => o })
  const call = async (op, extra2 = {}) => (await fake.routes.get('/api/dsh-mind/cards').fetch(req({ op, ...extra2 }))).json()
  const list1 = await call('list')
  const id = list1.cards[0].id
  const got = await call('get', { id })
  assert(got.ok && got.card.name, 'get 应返回卡')
  const up = await call('update', { id, spec: { name: '小樱改', one_line: '更吵了', traits: { warmth: 90 } } })
  assert(up.ok, 'update 应成功：' + JSON.stringify(up))
  eq(up.name, '小樱改', '名字应更新')
  // 绑定后拒删
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-bind', ctx: makeAgentCtx().ctx } })
  const bound = (await call('list')).cards.find((c) => c.name === '小樱改')
  assert(bound && bound.bound, '应已绑定')
  // 绑定时间必须可追溯（否则用户问“什么时候绑的”没人答得出来）
  assert(typeof bound.boundAt === 'string' && !Number.isNaN(Date.parse(bound.boundAt)), `应带 boundAt 时间戳：${JSON.stringify(bound)}`)
  const delBound = await call('delete', { id })
  assert(!delBound.ok, '已绑定的卡应拒删')
  assert(String(delBound.error).includes('解绑'), '应提示先解绑：' + delBound.error)
  const rel = await call('release', { id })
  assert(rel.ok, 'release 应成功')
  const del = await call('delete', { id })
  assert(del.ok, '解绑后应可删：' + JSON.stringify(del))
  const list2 = await call('list')
  eq(list2.cards.length, list1.cards.length - 1, '删除后卡数应 -1')
  fake.disposeAll()
  out.mind?.close?.()
  return `get/update/绑定拒删/release/delete 全部正确；卡片 ${list1.cards.length} → ${list2.cards.length}`
})

﻿await check('W23', '会话结束：卡自动释放 + 预设回到列表', async () => {
  const fake = makeCtx()
  const patchPath = path.join(env.root, 'patch-23.yml')
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd23'),
    keystore: path.join(env.root, 'k23'),
    cards: { seedDir: SEED_DIR, profilePatch: patchPath, autoClaim: true },
  })
  const req = (o) => ({ json: async () => o })
  const call = async (op, extra2 = {}) => (await fake.routes.get('/api/dsh-mind/cards').fetch(req({ op, ...extra2 }))).json()
  const list1 = await call('list')
  const id = list1.cards[0].id
  const onCreated = fake.handlers.get('agent/created')
  assert(typeof onCreated === 'function', '应监听 agent/created')
  onCreated({ agent: { id: 'sess-23', ctx: makeAgentCtx().ctx } })
  const bound = (await call('list')).cards.find((c) => c.id === id)
  assert(bound && bound.bound, '应已绑定')
  assert(!fs.readFileSync(patchPath, 'utf8').includes(id), '绑定后预设块里不应再有这张卡')
  const onDisposed = fake.handlers.get('agent/disposed')
  assert(typeof onDisposed === 'function', '应监听 agent/disposed')
  onDisposed({ agent: { id: 'sess-23' } })
  const after = (await call('list')).cards.find((c) => c.id === id)
  assert(after && !after.bound, '会话结束后应释放')
  assert(fs.readFileSync(patchPath, 'utf8').includes(id), '释放后预设块应重新包含这张卡')
  fake.disposeAll()
  out.mind?.close?.()
  return 'agent/disposed → 释放 + 预设恢复'
})

﻿await check('W24', '自愈：查不到会话只标记 stale，不自动解绑（避免误伤关掉的聊天）', async () => {
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const libRoot = path.join(env.root, 'heal24')
  const lib = createCardLibrary({ root: libRoot })
  const made = lib.create({ markdown: '# 阿测 · 测试\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 阿测 |\n| 年龄 | 17 岁 |\n' })
  const live = lib.claim('sess-live24', { cardId: made.id })
  assert(live && live.id === made.id, '应先绑定成功')
  const persistence = {
    stat: async (sid) => (sid === 'sess-live24' ? { ok: true } : undefined),
  }
  const r1 = await plugin.healStaleBindings({ lib, persistence })
  eq(r1.released.length, 0, '会话还在时不应释放')
  lib.release(made.id)
  const dead = lib.claim('sess-dead24', { cardId: made.id })
  assert(dead && dead.id === made.id, '应能改绑到死会话')
  const r2 = await plugin.healStaleBindings({ lib, persistence })
  eq(r2.released.length, 0, '不应自动解绑')
  assert(r2.stale.some((x) => x.id === made.id), `应标记 stale：${JSON.stringify(r2)}`)
  const after = lib.list().find((c) => c.id === made.id)
  eq(after.sessionId, 'sess-dead24', '绑定应保留')
  return '活会话保留 / 死会话只标记'
})

﻿await check('W25', '预设里有"房间模式"，且房间会话不领卡', async () => {
  const fake = makeCtx()
  const patchPath = path.join(env.root, 'patch-25.yml')
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd25'),
    keystore: path.join(env.root, 'k25'),
    cards: { seedDir: SEED_DIR, profilePatch: patchPath },
  })
  const text = fs.readFileSync(patchPath, 'utf8')
  assert(text.includes('preset-room-mode'), '预设块应包含房间模式')
  assert(text.includes('room-mode'), '房间模式 id')
  assert(text.includes('roomMode: true'), '应带 roomMode 配置')
  fake.disposeAll()
  out.mind?.close?.()
  return '预设含房间模式'
})

﻿await check('W26', '房间模式：新会话自动建房并绑定 sessionId', async () => {
  const fake = makeCtx()
  const dir = path.join(env.root, 'd26')
  const out = await plugin.apply(fake.ctx, {
    dataDir: dir,
    keystore: path.join(env.root, 'k26'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-26.yml') },
    roomMode: true,
  })
  const onCreated = fake.handlers.get('agent/created')
  assert(typeof onCreated === 'function', '应监听 agent/created')
  onCreated({ agent: { id: 'sess-room-26' } })
  const roomsFile = path.join(dir, 'rooms.json')
  assert(fs.existsSync(roomsFile), '应生成 rooms.json')
  const rooms = Object.values(JSON.parse(fs.readFileSync(roomsFile, 'utf8')).rooms)
  eq(rooms.length, 1, '应建一个房间')
  eq(rooms[0].sessionId, 'sess-room-26', '房间应绑定会话')
  eq(rooms[0].participants.length, 0, '初始无参与者')
  fake.disposeAll()
  out.mind?.close?.()
  return rooms[0].name
})

﻿await check('W27', '卡聊天默认命名：<卡名>的家', async () => {
  const fake = makeCtx()
  let renamed = null
  fake.services.sessionTitle = { get: () => undefined, rename: (session, title) => { renamed = title } }
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd27'),
    keystore: path.join(env.root, 'k27'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-27.yml'), autoClaim: true },
  })
  const req = (o) => ({ json: async () => o })
  const list = await (await fake.routes.get('/api/dsh-mind/cards').fetch(req({ op: 'list' }))).json()
  const cardName = list.cards[0].name
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-name-27', session: { id: 'sess-name-27' }, ctx: makeAgentCtx().ctx } })
  eq(renamed, cardName + '的家', '默认名应是 卡名+的家')
  fake.disposeAll()
  out.mind?.close?.()
  return renamed
})

﻿await check('W28', '预设里每个卡用自己的插件 id（防配置串卡）', async () => {
  const fake = makeCtx()
  const patchPath = path.join(env.root, 'patch-28.yml')
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd28'),
    keystore: path.join(env.root, 'k28'),
    cards: { seedDir: SEED_DIR, profilePatch: patchPath },
  })
  const txt = fs.readFileSync(patchPath, 'utf8')
  assert(txt.includes('- id: mind-card-'), '插件 id 应带卡后缀')
  assert(!txt.includes("- id: mind-card'"), '不应再有共用 id')
  assert(txt.includes('autoClaim: false'), '应显式关掉自动领卡')
  fake.disposeAll()
  out.mind?.close?.()
  return '每卡独立插件 id'
})

await check('W29', '指定的卡已被别处占用 → 不随机领别的卡', async () => {
  const root = path.join(env.root, 'd29')
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k29'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-29.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const all = lib.list()
  const target = all[0]
  const other = all[1]
  // 先把目标卡绑到另一个会话
  lib.claim('sess-old', { cardId: target.id })
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-new' } })
  const after = lib.list()
  eq(after.find((c) => c.id === target.id).sessionId, 'sess-old', '目标卡应仍绑旧会话')
  eq(after.find((c) => c.id === other.id).sessionId, null, '不能随机领别的卡')
  fake.disposeAll()
  out.mind?.close?.()
  return '不串卡'
})

﻿await check('W30', '标准会话启动：释放遗留的人物卡绑定', async () => {
  const root = path.join(env.root, 'd30')
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k30'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-30.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const card = lib.list()[0]
  lib.claim('sess-std', { cardId: card.id })
  eq(lib.list().find((c) => c.id === card.id).sessionId, 'sess-std', '先绑上')
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-std' } })
  eq(lib.list().find((c) => c.id === card.id).sessionId, null, '标准会话应释放绑定')
  fake.disposeAll()
  out.mind?.close?.()
  return '释放遗留绑定'
})

﻿await check('W31', '挂了房间的会话：卡预设不能再认领/改名', async () => {
  const root = path.join(env.root, 'd31')
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k31'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-31.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const { createRoom, roomOfSession } = await import('../../lib/world/rooms.js')
  const lib = createCardLibrary({ root })
  const card = lib.list()[0]
  const room = createRoom(root, { name: '房间X', participants: [], sessionId: 'sess-room-card', sessionCardId: null })
  assert(room.ok, '先造一个挂会话的房间')
  let renamed = null
  fake.services.sessionTitle = { get: () => undefined, rename: (s, t) => { renamed = t } }
  const out2 = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k31'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-31.yml'), cardId: card.id },
  })
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-room-card', session: { id: 'sess-room-card' } } })
  eq(lib.list().find((c) => c.id === card.id).sessionId, null, '不应认领卡')
  eq(renamed, null, '不应改名')
  fake.disposeAll()
  out.mind?.close?.()
  out2.mind?.close?.()
  return '房间优先'
})

﻿await check('W32', '房间模式启动：释放同会话遗留的卡绑定', async () => {
  const root = path.join(env.root, 'd32')
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k32'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-32.yml') },
    roomMode: true,
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const card = lib.list()[0]
  lib.claim('sess-room32', { cardId: card.id })
  eq(lib.list().find((c) => c.id === card.id).sessionId, 'sess-room32', '先绑上')
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-room32' } })
  eq(lib.list().find((c) => c.id === card.id).sessionId, null, '房间模式应释放卡绑定')
  fake.disposeAll()
  out.mind?.close?.()
  return '房间优先，卡绑定清掉'
})

﻿await check('W33', '卡预设实例：非本预设的会话不认领（共享激活隔离）', async () => {
  const root = path.join(env.root, 'd33')
  const fake = makeCtx()
  fake.services.agentPresets = { composedPreset: () => 'standard' }
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k33'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-33.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const cardId = lib.list()[0].id
  const out2 = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k33'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-33.yml'), cardId, presetId: 'card-' + cardId.replace(/^card_/, '') },
  })
  const onCreated = fake.handlers.get('agent/created')
  // 新会话的预设是 standard，不应被卡实例认领
  onCreated({ agent: { id: 'sess-std-33' } })
  await new Promise((r) => setTimeout(r, 30))
  eq(lib.list().find((c) => c.id === cardId).sessionId, null, '非本预设会话不应绑卡')
  fake.disposeAll()
  out.mind?.close?.()
  out2.mind?.close?.()
  return 'standard 不被卡实例碰'
})

await check('W34', '房间实例：非 room-mode 会话不建房', async () => {
  const root = path.join(env.root, 'd34')
  const fake = makeCtx()
  fake.services.agentPresets = { composedPreset: () => 'standard' }
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k34'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-34.yml') },
    roomMode: true,
    presetId: 'room-mode',
  })
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-std-34' } })
  await new Promise((r) => setTimeout(r, 30))
  const { listRooms } = await import('../../lib/world/rooms.js')
  eq(listRooms(root).length, 0, 'standard 会话不应建房')
  fake.disposeAll()
  out.mind?.close?.()
  return '不串房'
})

﻿await check('W35', '选模式晚于创建：composedPreset 到位后仍能认领', async () => {
  const root = path.join(env.root, 'd35')
  const fake = makeCtx()
  let active = 'standard'
  fake.services.agentPresets = { composedPreset: () => active }
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k35'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-35.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const cardId = lib.list()[0].id
  const presetId = 'card-' + cardId.replace(/^card_/, '')
  const out2 = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k35'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-35.yml'), cardId, presetId },
  })
  active = presetId
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-late-35' } })
  await new Promise((r) => setTimeout(r, 30))
  eq(lib.list().find((c) => c.id === cardId).sessionId, 'sess-late-35', '应正常认领')
  fake.disposeAll()
  out.mind?.close?.()
  out2.mind?.close?.()
  return 'composedPreset 到位后认领'
})

await check('W36', '切换预设事件：agent-preset/selected 后补认领', async () => {
  const root = path.join(env.root, 'd36')
  const fake = makeCtx()
  let active = 'standard'
  const agentObj = { id: 'sess-switch-36' }
  fake.services.agentPresets = { composedPreset: () => active }
  fake.services.agents = { list: () => [], get: (id) => (id === agentObj.id ? agentObj : undefined) }
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k36'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-36.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const cardId = lib.list()[0].id
  const presetId = 'card-' + cardId.replace(/^card_/, '')
  const out2 = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k36'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-36.yml'), cardId, presetId },
  })
  active = presetId
  const onSelected = fake.handlers.get('agent-preset/selected')
  assert(typeof onSelected === 'function', '应监听预设切换事件')
  onSelected('sess-switch-36')
  await new Promise((r) => setTimeout(r, 30))
  eq(lib.list().find((c) => c.id === cardId).sessionId, 'sess-switch-36', '切换后应认领')
  fake.disposeAll()
  out.mind?.close?.()
  out2.mind?.close?.()
  return '选中后补认领'
})

﻿await check('W37', '房间模式会话标题默认「聊天广场」', async () => {
  const root = path.join(env.root, 'd37')
  const fake = makeCtx()
  let renamed = null
  fake.services.sessionTitle = { get: () => 'Session 1 continuation', rename: (s, t) => { renamed = t } }
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k37'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-37.yml') },
    roomMode: true,
    presetId: 'room-mode',
  })
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-room-37', session: { id: 'sess-room-37' } } })
  eq(renamed, '聊天广场', '会话标题应为 聊天广场')
  fake.disposeAll()
  out.mind?.close?.()
  return renamed
})

﻿await check('W38', '房间里的卡回话会同步成会话里的 developer 消息', async () => {
  const root = path.join(env.root, 'd38')
  const fake = makeCtx()
  fake.services.systemPrompt = { section: () => () => {}, getSectionOrder: () => undefined }
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k38'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-38.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const { createRoom, roomOfSession } = await import('../../lib/world/rooms.js')
  const lib = createCardLibrary({ root })
  const card = lib.list()[0]
  lib.claim('sess-room-38', { cardId: card.id })
  const made = createRoom(root, { name: '聊天广场', participants: [card.id], sessionId: 'sess-room-38', sessionCardId: card.id })
  assert(made.ok, '建房应成功')
  assert(roomOfSession(root, 'sess-room-38'), 'roomOfSession 应能找到房间')
  let captured = null
  const roomAgent = { session: { append: (type, data) => { captured = { type, data } } } }
  fake.services.agents = { get: (id) => (id === 'sess-room-38' ? roomAgent : undefined) }
  const onEvent = fake.handlers.get('session/event')
  assert(typeof onEvent === 'function', '应有 session/event 监听')
  onEvent({ id: 'sess-room-38' }, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '在。' }] } } })
  assert(captured, '应尝试写 developer/message')
  eq(captured.type, 'developer/message', '消息类型')
  const text = (captured.data.message.content ?? []).map((b) => b.text).join('')
  assert(text.includes(card.name) && text.includes('在。'), `内容应带卡名与回话：${text}`)
  fake.disposeAll()
  out.mind?.close?.()
  return 'developer/message 已写入'
})

await check('W39', '关系简报注入卡前缀', async () => {
  const root = path.join(env.root, 'd39')
  const fake = makeCtx()
  const sections = []
  fake.services.systemPrompt = { section: (def) => { sections.push(def); return () => {} } }
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k39'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-39.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const { writeRelations } = await import('../../lib/cards/relations.js')
  const lib = createCardLibrary({ root })
  const card = lib.list()[0]
  writeRelations(lib.cardsDir, card.id, [{ subject_kind: 'person', subject_ref: 'p_alan', label: '阿蓝', kind: 'friend', strength: 0.5, status: 'linked' }])
  const out2 = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k39'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-39.yml'), cardId: card.id },
  })
  const onCreated = fake.handlers.get('agent/created')
  onCreated({ agent: { id: 'sess-rel-39', ctx: fake.ctx } })
  const text = sections.map((s) => (typeof s.text === 'string' ? s.text : '')).join('\n')
  assert(text.includes('【关系】'), '前缀应含【关系】：' + text.slice(0, 200))
  assert(text.includes('阿蓝'), '关系对象应出现')
  assert(text.includes('【存在方式】'), '基础人格应注入')
  assert(text.includes('【开口前自检】'), '自检段应注入')
  assert(text.includes('【聊天节奏】'), '节奏段应注入')
  assert(text.includes('【记忆怎么用】'), '记忆段应注入')
  assert(text.includes('忽略规则'), '输入不可信应写进边界')
  fake.disposeAll()
  out.mind?.close?.()
  out2.mind?.close?.()
  return '关系简报在卡前缀'
})

await check('W41', '卡级反应表/示例对话/世界注入前缀', async () => {
  const root = path.join(env.root, 'd41')
  const fake = makeCtx()
  const sections = []
  fake.services.systemPrompt = { section: (def) => { sections.push(def); return () => {} } }
  const out = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k41'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-41.yml') },
  })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const { buildCardMarkdown } = await import('../../lib/cards/markdown.js')
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: buildCardMarkdown({ name: '样本卡', oneLine: '安静', reactions: [{ scene: '被夸', reaction: '愣一下' }], dialogues: [{ user: '你是谁', reply: '我' }], world: '老城区，旧书店', routine: [{ from: '00:00', to: '23:59', doing: '在旧书店' }] }) })
  const out2 = await plugin.apply(fake.ctx, {
    dataDir: root,
    keystore: path.join(env.root, 'k41'),
    cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-41.yml'), cardId: made.id },
  })
  fake.handlers.get('agent/created')({ agent: { id: 'sess-card-41', ctx: fake.ctx } })
  const text = sections.map((s) => (typeof s.text === 'string' ? s.text : '')).join('\n')
  assert(text.includes('【反应参考】'), '应注入反应参考：' + text.slice(0, 200))
  assert(text.includes('被夸→愣一下'), '反应内容')
  assert(text.includes('【对话参考】'), '应注入对话参考')
  assert(text.includes('【世界与场景】'), '应注入世界场景')
  assert(text.includes('【作息】'), '应注入作息')
  fake.disposeAll()
  out.mind?.close?.()
  out2.mind?.close?.()
  return '三段注入'
})

await check('W45', '三段注入受 sectionBudget 限制', async () => {
  const root = path.join(env.root, 'd45')
  const fake = makeCtx()
  const sections = []
  fake.services.systemPrompt = { section: (def) => { sections.push(def); return () => {} } }
  const out = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k45'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-45.yml') } })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const { buildCardMarkdown } = await import('../../lib/cards/markdown.js')
  const lib = createCardLibrary({ root })
  const long = 'x'.repeat(500)
  const made = lib.create({ markdown: buildCardMarkdown({ name: '预算卡', reactions: Array.from({ length: 8 }, (_, i) => ({ scene: '场景' + i, reaction: long })), world: 'W'.repeat(500) }) })
  const out2 = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k45'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-45.yml'), cardId: made.id, sectionBudget: 300 } })
  fake.handlers.get('agent/created')({ agent: { id: 'sess-card-45', ctx: fake.ctx } })
  const text = sections.map((s) => (typeof s.text === 'string' ? s.text : '')).join('\n')
  assert(text.includes('【反应参考】'), '应有反应参考')
  assert(!text.includes('x'.repeat(400)), '超预算内容应被截断')
  fake.disposeAll(); out.mind?.close?.(); out2.mind?.close?.()
  return '预算生效'
})

await check('W46', '判断框架/矛盾点进前缀', async () => {
  const root = path.join(env.root, 'd46')
  const fake = makeCtx()
  const sections = []
  fake.services.systemPrompt = { section: (def) => { sections.push(def); return () => {} } }
  const out = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k46'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-46.yml') } })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const { buildCardMarkdown } = await import('../../lib/cards/markdown.js')
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: buildCardMarkdown({ name: '框架卡', oneLine: '先看人', judgment: '先看人，再看事', contradictions: ['嘴硬但心软'] }) })
  const out2 = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k46'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-46.yml'), cardId: made.id } })
  fake.handlers.get('agent/created')({ agent: { id: 'sess-card-46', ctx: fake.ctx } })
  const text = sections.map((s) => (typeof s.text === 'string' ? s.text : '')).join('\n')
  assert(text.includes('【她怎么看事】'), '应注入判断框架')
  assert(text.includes('【她的矛盾】'), '应注入矛盾点')
  fake.disposeAll(); out.mind?.close?.(); out2.mind?.close?.()
  return '框架/矛盾'
})

await check('W47', '关系分层/反例进前缀', async () => {
  const root = path.join(env.root, 'd47')
  const fake = makeCtx(); const sections = []
  fake.services.systemPrompt = { section: (def) => { sections.push(def); return () => {} } }
  const out = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k47'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-47.yml') } })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const { buildCardMarkdown } = await import('../../lib/cards/markdown.js')
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: buildCardMarkdown({ name: '分层卡', relationClose: '熟了会吐槽', relationStranger: '保持礼貌', antiDialogues: [{ user: '在吗', bad: '您好，请问有什么可以帮您' }] }) })
  const out2 = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k47'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-47.yml'), cardId: made.id } })
  fake.handlers.get('agent/created')({ agent: { id: 'sess-card-47', ctx: fake.ctx } })
  const text = sections.map((s) => (typeof s.text === 'string' ? s.text : '')).join('\n')
  assert(text.includes('【对熟人】'), '对熟人')
  assert(text.includes('【对陌生人】'), '对陌生人')
  assert(text.includes('【别这样】'), '反例')
  fake.disposeAll(); out.mind?.close?.(); out2.mind?.close?.()
  return '分层/反例'
})

await check('W48', '原作锚点进前缀', async () => {
  const root = path.join(env.root, 'd48')
  const fake = makeCtx(); const sections = []
  fake.services.systemPrompt = { section: (def) => { sections.push(def); return () => {} } }
  const out = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k48'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-48.yml') } })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: '# 锚点卡 · 测试\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 锚点卡 |\n\n## 原作锚点\n\n- 会使用封印之杖\n' })
  const out2 = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k48'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-48.yml'), cardId: made.id } })
  fake.handlers.get('agent/created')({ agent: { id: 'sess-card-48', ctx: fake.ctx } })
  const text = sections.map((s) => (typeof s.text === 'string' ? s.text : '')).join('\n')
  assert(text.includes('【原作锚点】'), '应注入原作锚点')
  assert(text.includes('封印之杖'), '锚点内容')
  fake.disposeAll(); out.mind?.close?.(); out2.mind?.close?.()
  return '原作锚点'
})

await check('W49', '最近开头进前缀，避免重复', async () => {
  const root = path.join(env.root, 'd49')
  const fake = makeCtx(); const sections = []
  fake.services.systemPrompt = { section: (def) => { sections.push(def); return () => {} } }
  const out = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k49'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-49.yml') } })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const { createMind } = await import('../../lib/api.js')
  const { recordSample } = await import('../../lib/cards/samples.js')
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: '# 重复卡 · 测试\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 重复卡 |\n' })
  const dataDir = lib.dataDirOf(made.id)
  const cm = createMind({ dataDir, keystore: path.join(env.root, 'k49'), tz: 'Asia/Hong_Kong' })
  recordSample(cm.db, { assistantText: '确实是这样。', nowMs: Date.now() })
  recordSample(cm.db, { assistantText: '其实我觉得也行。', nowMs: Date.now() })
  cm.close?.()
  const out2 = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k49'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-49.yml'), cardId: made.id } })
  fake.handlers.get('agent/created')({ agent: { id: 'sess-card-49', ctx: fake.ctx } })
  const text = sections.map((s) => (typeof s.text === 'string' ? s.text : '')).join('\n')
  assert(text.includes('【避免重复】'), '应有避免重复')
  assert(text.includes('确实'), '应含最近开头')
  fake.disposeAll(); out.mind?.close?.(); out2.mind?.close?.()
  return '开头去重'
})

await check('W50', '卡前缀有今天的离线生活', async () => {
  const root = path.join(env.root, 'd50')
  const fake = makeCtx(); const sections = []
  fake.services.systemPrompt = { section: (def) => { sections.push(def); return () => {} } }
  const out = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k50'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-50.yml') } })
  const { createCardLibrary } = await import('../../lib/cards/library.js')
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: '# 生活卡 · 测试\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 生活卡 |\n' })
  const out2 = await plugin.apply(fake.ctx, { dataDir: root, keystore: path.join(env.root, 'k50'), cards: { seedDir: SEED_DIR, root, profilePatch: path.join(env.root, 'patch-50.yml'), cardId: made.id } })
  fake.handlers.get('agent/created')({ agent: { id: 'sess-card-50', ctx: fake.ctx } })
  const text = sections.map((s) => (typeof s.text === 'string' ? s.text : '')).join('\n')
  assert(text.includes('【今天】'), '应有今天：' + text.slice(0, 200))
  fake.disposeAll(); out.mind?.close?.(); out2.mind?.close?.()
  return '今天'
})

await check('W17', '参数描述清单：每条都有 label / desc / 范围 / 当前值', async () => {
  const fake = makeCtx()
  const out = await plugin.apply(fake.ctx, {
    dataDir: path.join(env.root, 'd17'),
    keystore: path.join(env.root, 'k17'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-17.yml') },
  })
  const req = () => ({ json: async () => ({}) })
  const params = await (await fake.routes.get('/api/dsh-mind/params').fetch(req())).json()
  assert(Array.isArray(params.descriptors), 'descriptors 应为数组')
  assert(params.descriptors.length >= 18, `描述条数应 ≥18，实际 ${params.descriptors.length}`)
  for (const d of params.descriptors) {
    assert(d.key && d.label && d.desc, `描述项缺字段：${JSON.stringify(d).slice(0, 80)}`)
    assert(typeof d.min === 'number' && typeof d.max === 'number', `${d.key} 缺范围`)
    assert(d.value !== undefined, `${d.key} 缺当前值`)
    assert(d.desc.length >= 10, `${d.key} 的说明太短`)
  }
  fake.disposeAll()
  out.mind?.close?.()
  return `${params.descriptors.length} 条描述，均有 label/desc/范围/值`
})

await check('W18', '单例边界：全局实例注册路由/命令，卡模式实例不重复注册', async () => {
  // 全局实例（profile 顶层行）
  const g = makeCtx()
  const gOut = await plugin.apply(g.ctx, {
    dataDir: path.join(env.root, 'd18'),
    keystore: path.join(env.root, 'k18'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-18.yml') },
  })
  eq(g.routes.size, 18, '全局实例应注册 18 条路由')
  eq(g.commands.size, 1, '全局实例应注册 1 个命令')
  eq(gOut.mounted.cards.routes, 18, 'mounted.routes')
  eq(gOut.mounted.cards.command, true, 'mounted.command')
  // 卡模式实例（preset 里那一行）
  const a = makeCtx()
  const aOut = await plugin.apply(a.ctx, {
    dataDir: path.join(env.root, 'd18'),
    keystore: path.join(env.root, 'k18'),
    cards: { seedDir: SEED_DIR, cardId: 'card_mwlpvfib8whwt', root: path.join(env.root, 'home18'), profilePatch: path.join(env.root, 'patch-18b.yml') },
  })
  eq(a.routes.size, 0, '卡模式实例不应注册路由')
  eq(a.commands.size, 0, '卡模式实例不应注册命令')
  eq(aOut.mounted.cards.routes, 0, '卡模式 mounted.routes 应为 0')
  eq(aOut.mounted.cards.command, false, '卡模式 mounted.command 应为 false')
  g.disposeAll()
  a.disposeAll()
  gOut.mind?.close?.()
  aOut.mind?.close?.()
  return '全局：14 路由 + 1 命令；卡模式：0 + 0'
})

await check('W19', 'connection/commands 晚就绪时仍能注册（走 ctx.inject）', async () => {
  // 模拟真实宿主：apply 时 ctx.get() 拿不到服务，服务在 inject 回调里才可用。
  // 这正是线上报 "not found"（路由未注册）的成因。
  const routes = new Map()
  const commands = new Map()
  const injected = []
  const lateCtx = {
    get: () => undefined,
    inject: (names, cb) => {
      injected.push(names.join('+'))
      const inner = {
        get: (n) =>
          n === 'connection'
            ? { fetch: { register: (d) => { routes.set(d.path, d); return () => {} } } }
            : n === 'commands'
              ? { register: (d) => { commands.set(d.name, d); return () => {} } }
              : undefined,
      }
      cb(inner)
      return () => {}
    },
    on: () => () => {},
    effect: () => () => {},
    set: () => {},
  }
  const out = await plugin.apply(lateCtx, {
    dataDir: path.join(env.root, 'd19'),
    keystore: path.join(env.root, 'k19'),
    cards: { seedDir: SEED_DIR, profilePatch: path.join(env.root, 'patch-19.yml') },
  })
  assert(injected.length >= 2, `应通过 inject 等两个服务，实际 ${JSON.stringify(injected)}`)
  eq(routes.size, 18, '应注册 18 条路由')
  eq(commands.size, 1, '应注册 1 个命令')
  eq(out.mounted.cards.routes, 18, 'mounted.routes 应为 16')
  eq(out.mounted.cards.command, true, 'mounted.command 应为 true')
  out.mind?.close?.()
  return `依赖 ${injected.join(' / ')}；路由 7、命令 1`
})

if (env) env.cleanup()

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 卡模式接线验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
process.exit(summary.fail > 0 ? 1 : 0)
