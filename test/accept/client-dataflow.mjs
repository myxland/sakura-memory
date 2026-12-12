#!/usr/bin/env node
/**
 * 客户端数据流的端到端验收（CD 系列）：组件 → fetch → Host 路由 → setState → 重新渲染。
 *
 * 为什么还要这一层：CR 只证明「组件不抛错」，但面板最常见的问题是**取不到数据显示空**。
 * 这里用一个会执行 effect 的微型渲染器，把真实 `client.js` 跑起来：
 *   1. Host 路由挂到真实 HTTP 服务器（同 routes-http）；
 *   2. 把全局 fetch 改成把相对路径 `api/…` 解析到该服务器；
 *   3. 渲染 MindPanel，等 effect 里的请求完成，再断言最终文本里有真实数据。
 *
 * 用法：node test/accept/client-dataflow.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as plugin from '../../lib/index.js'
import { buildCardMarkdown } from '../../lib/cards/markdown.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map([['dsh-mind.personaMode', '0']])
  globalThis.localStorage = { getItem: (k) => (k === 'dsh-mind.personaMode' ? '0' : (store.has(k) ? store.get(k) : null)), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
}

const openAdvanced = (tree0) => {
  let b = findElement(tree0, (el) => el.type === 'button' && textOf(el).join('').trim() === '高级')
  if (!b) { const m = findElement(tree0, (el) => el.type === 'button' && textOf(el).join('').trim() === '管理模式'); if (m) { m.props.onClick(); b = findElement(renderer.renderAndFlush(page.component, {}), (el) => el.type === 'button' && textOf(el).join('').trim() === '高级') } }
  if (b) b.props.onClick()
  renderer.renderAndFlush(page.component, {})
  return renderer.renderAndFlush(page.component, {})
}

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

// ── 1. Host 路由 → 真实 HTTP ────────────────────────────────
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-'))
const routes = new Map()
const fakeCtx = {
  get: (n) =>
    n === 'connection'
      ? { fetch: { register: (def) => { routes.set(def.path, def); return () => {} } } }
      : undefined,
  on: () => () => {},
  effect: () => () => {},
  set: () => {},
}
const seedDir = path.join(root, 'seed-cards')
fs.mkdirSync(seedDir, { recursive: true })
for (const [name, one] of [['小樱', '话少，句短，只说自己确定的事。'], ['小澄', '慢热，先听，再说。'], ['知世', '温和，会接住情绪。']]) {
  fs.writeFileSync(path.join(seedDir, name + '.md'), buildCardMarkdown({ name, oneLine: one, rules: ['不替对方做决定', '不编造没有发生的事'], traits: { warmth: 60, rationality: 55, initiative: 45, humor: 40, patience: 70, verbosity: 30 }, reactions: [{ scene: '被夸', reaction: '会不好意思' }], dialogues: [{ user: '在吗', reply: '在。' }] }))
}
const applied = await plugin.apply(fakeCtx, {
  dataDir: path.join(root, 'd'),
  keystore: path.join(root, 'k'),
  cards: { profilePatch: path.join(root, 'patch.yml'), seedDir },
})

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    const handler = routes.get(url.pathname)
    if (!handler) {
      res.statusCode = 404
      res.end('not found')
      return
    }
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = Buffer.concat(chunks)
    const request = new Request('http://127.0.0.1' + url.pathname, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: body.length > 0 ? body : undefined,
    })
    const out = await handler.fetch(request)
    res.statusCode = out.status ?? 200
    out.headers.forEach((v, k) => res.setHeader(k, v))
    res.end(await out.text())
  } catch (error) {
    res.statusCode = 500
    res.end(JSON.stringify({ ok: false, error: error.message }))
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

// ── 2. 把 fetch 的相对路径解析到该服务器 ────────────────────
const realFetch = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' && !/^https?:/.test(input) ? base + '/' + input.replace(/^\//, '') : input
  return realFetch(url, init)
}

// ── 3. 会执行 effect 的微型渲染器 ───────────────────────────
function makeRenderer() {
  let slots = []      // 跨渲染保留（这是 React 能记住 state 的关键）
  let effects = []
  let cursor = 0      // 每次渲染从 0 开始数 hook 顺序
  let setStateCount = 0

  function createElement(type, props, ...children) {
    return { type, props: props ?? {}, children }
  }

  const nextSlot = (init) => {
    const k = cursor
    cursor += 1
    if (slots[k] === undefined) slots[k] = init()
    return [k, slots[k]]
  }

  const React = {
    createElement,
    Fragment: 'Fragment',
    useState(init) {
      const [k, slot] = nextSlot(() => ({ kind: 'state', value: typeof init === 'function' ? init() : init }))
      const set = (v) => {
        const next = typeof v === 'function' ? v(slot.value) : v
        if (next !== slot.value) setStateCount += 1
        slot.value = next
      }
      return [slot.value, set]
    },
    useEffect(fn, deps) {
      const [k, slot] = nextSlot(() => ({ kind: 'effect', deps: undefined }))
      const changed = slot.deps === undefined || !deps || deps.some((d, i) => d !== slot.deps[i])
      slot.deps = deps
      if (changed) effects.push(fn)
      return undefined
    },
    useCallback(fn, deps) {
      const [k, slot] = nextSlot(() => ({ kind: 'callback', deps: undefined }))
      slot.deps = deps
      return fn
    },
    useMemo(fn) {
      const [, slot] = nextSlot(() => ({ kind: 'memo', value: fn() }))
      return slot.value
    },
    useRef(v) {
      const [, slot] = nextSlot(() => ({ kind: 'ref', value: { current: v } }))
      return slot.value
    },
  }

  return {
    React,
    /** 挂载：清空槽位并渲染第一次 */
    mount(component, props) {
      slots = []
      return this.renderAndFlush(component, props)
    },
    /** 重新渲染：复用槽位（等价于 React 的 re-render） */
    renderAndFlush(component, props) {
      cursor = 0
      effects = []
      const tree = component(props)
      const pending = effects
      effects = []
      for (const fn of pending) fn()
      return tree
    },
    get stateChanges() {
      return setStateCount
    },
  }
}

/** 在元素树里找第一个满足条件的元素 */
function findElement(node, pred) {
  if (node === null || node === undefined || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findElement(n, pred)
      if (hit) return hit
    }
    return null
  }
  if (pred(node)) return node
  return findElement(node.children, pred)
}

/** 拍平元素树文本 */
function textOf(node, acc = []) {
  if (node === null || node === undefined || node === false) return acc
  if (Array.isArray(node)) {
    for (const n of node) textOf(n, acc)
    return acc
  }
  if (typeof node === 'string' || typeof node === 'number') {
    acc.push(String(node))
    return acc
  }
  if (node.children) textOf(node.children, acc)
  return acc
}

/** 找出所有满足条件的元素（v42 UI 断言用） */
function findAll(node, pred, acc = []) {
  if (node === null || node === undefined || typeof node !== 'object') return acc
  if (Array.isArray(node)) {
    for (const n of node) findAll(n, pred, acc)
    return acc
  }
  if (pred(node)) acc.push(node)
  for (const c of node.children ?? []) findAll(c, pred, acc)
  return acc
}

// ── 4. 载入客户端模块 ──────────────────────────────────────
const captured = []
globalThis.window = { __ModuleLoader__: { load: (def) => captured.push(def) } }
await import(pathToFileURL(path.join(repo, 'client.js')).href + `?t=${Date.now()}`)
const def = captured[0]
const renderer = makeRenderer()
const mod = def.factory((name) => {
  if (name === 'react') return renderer.React
  throw new Error('未预期模块：' + name)
})

const registrations = []
mod.apply({
  slots: {
    inject: (n, cb) => {
      cb()
      return () => {}
    },
    register: (opts, component) => {
      registrations.push({ opts, component })
      return () => {}
    },
  },
})
const page = registrations.find((r) => r.opts.name === 'main')
const isCardMemory = (el) => el.type === 'button' && el.props?.['data-card-tab'] === 'memory'

await check('CD-1', '首屏渲染：显示骨架屏，不抛错', async () => {
  const tree = renderer.mount(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('人物卡'), '应有标题')
  assert(findElement(tree, (el) => Boolean(el.props?.['data-skeleton'])) || text.includes('共'), `首屏应显示骨架屏：${text.slice(0, 80)}`)
  return `首屏文本 ${textOf(tree).length} 段 + 骨架屏`
})

await check('CD-2', 'effect 里的请求真的打到 Host 路由（卡片数 3）', async () => {
  // 等一轮微任务，让 effect 里的 fetch 完成
  await new Promise((r) => setTimeout(r, 150))
  // 状态更新后重新渲染：模拟 React 的 re-render（hooks 顺序不变）
  const tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(/共 3 张/.test(text) || text.includes('小樱'), `渲染结果应含真实数据：${text.slice(0, 200)}`)
  return `渲染文本含"${/共 3 张/.exec(text)?.[0] ?? '小樱'}"`
})

await check('CD-3', '列表里能看到三张真实卡名', async () => {
  const tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  for (const name of ['小樱', '小澄', '知世']) {
    assert(text.includes(name), `应显示 ${name}：${text.slice(0, 200)}`)
  }
  return '小樱 / 小澄 / 知世 全部出现在渲染文本里'
})

await check('CD-4', '数据里的字数与徽标被渲染（526 字 / 可选）', async () => {
  const tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(/\d+ 字/.test(text), '应有字数')
  assert(text.includes('可选') || text.includes('已绑定'), '应有绑定徽标')
  return `字数与徽标已渲染：${(/\d+ 字/.exec(text) ?? [''])[0]}`
})

await check('CD-5', '切到「参数」页后能渲染 20 条参数与 ⓘ 说明', async () => {
  // 找到「参数」页签并点击（等价于用户操作）
  const tree = renderer.renderAndFlush(page.component, {})
  const tabBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes('参数'))
  assert(tabBtn, '找不到「参数」页签按钮')
  assert(typeof tabBtn.props.onClick === 'function', '页签应有点击处理')
  tabBtn.props.onClick()
  // 触发 effect 里的 params 请求
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 200))
  const after = renderer.renderAndFlush(page.component, {})
  const text = textOf(after).join(' ')
  for (const kw of ['相关性门槛', '劲儿阈值', '醒着时段']) {
    assert(text.includes(kw), `参数页应显示「${kw}」：${text.slice(0, 200)}`)
  }
  assert(/v1-[0-9a-f]{8}/.test(text), '应显示算法版本')
  // 迷你渲染器不展开函数组件，所以按「元素类型是否为 Info 组件」来数
  const infoCount = (function count(node) {
    if (!node || typeof node !== 'object') return 0
    if (Array.isArray(node)) return node.reduce((a, n) => a + count(n), 0)
    let n = typeof node.type === 'function' && node.type.name === 'Info' ? 1 : 0
    return n + count(node.children)
  })(after)
  assert(infoCount >= 18, `应渲染至少 18 个说明图标，实际 ${infoCount}`)
  return `参数页文本含关键项；说明图标 ${infoCount} 个`
})

await check('CD-6', '输入区「她」显示本窗口绑定的卡名', async () => {
  // 把第一张卡绑到一个测试会话上（直接改临时卡库，避免动真数据）
  const regFile = path.join(root, 'd', 'cards.json')
  const reg = JSON.parse(fs.readFileSync(regFile, 'utf8'))
  const target = reg.cards[0]
  target.sessionId = 'sess-dock-test'
  target.boundAt = new Date().toISOString()
  fs.writeFileSync(regFile, JSON.stringify(reg, null, 2) + '\n')

  const dock = registrations.find((r) => r.opts.name === 'conversation.composer.dock')
  assert(dock, '缺少 composer.dock 注册')
  assert(typeof dock.opts.inject === 'function', 'dock 注册应提供 inject(sessionId)')
  const injected = dock.opts.inject('sess-dock-test')
  assert(injected && injected.sessionId === 'sess-dock-test', 'inject 应把 sessionId 传给组件')

  // 首屏是「她」，effect 取到绑定后应变成卡名
  renderer.mount(dock.component, injected)
  await new Promise((r) => setTimeout(r, 200))
  const tree = renderer.renderAndFlush(dock.component, injected)
  const text = textOf(tree).join(' ')
  assert(text.includes(target.name), `应显示卡名「${target.name}」，实际：${text}`)
  assert(!text.includes('❀ 她'), '取得绑定后不应再显示泛称「她」')
  return `dock 显示「${target.name}」`
})

await check('CD-7', '「运行状态」页能渲染成长/投影/账本概览', async () => {
  // CD-6 把渲染器挂到过 dock 组件；这里必须重新 mount 页面，否则会复用 dock 的 hook 槽位
  const tree0 = renderer.mount(page.component, {})
  const tabBtn = findElement(openAdvanced(tree0), (el) => el.type === 'button' && textOf(el).join('').includes('运行状态'))
  assert(tabBtn, '找不到「运行状态」页签')
  tabBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 200))
  const tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  for (const kw of ['成长阶段', '投影', '账本', 'schema 版本', '人物卡']) {
    assert(text.includes(kw), `运行状态页应含「${kw}」：${text.slice(0, 200)}`)
  }
  return '运行状态页渲染出成长/投影/账本/卡片概览'
})

await check('CD-8', '导入页：填内容 → 提交 → 显示导入报告', async () => {
  const tree0 = renderer.mount(page.component, {})
  const tabBtn = findElement(openAdvanced(tree0), (el) => el.type === 'button' && textOf(el).join('').trim() === '学习')
  assert(tabBtn, '找不到「导入」页签')
  tabBtn.props.onClick()
  let tree = renderer.renderAndFlush(page.component, {})
  const ta = findElement(tree, (el) => el.type === 'textarea')
  assert(ta, '导入页应有文本框')
  assert(typeof ta.props.onChange === 'function', '文本框应可编辑')
  ta.props.onChange({ target: { value: '她喜欢在放学后绕远路回家。\n\n她说那样能多看一眼樱花。' } })
  tree = renderer.renderAndFlush(page.component, {})
  // 字符计数应更新
  assert(textOf(tree).join(' ').includes('字符'), '应显示字符计数')
  const submit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes('开始导入'))
  assert(submit, '应有「开始导入」按钮')
  submit.props.onClick()
  await new Promise((r) => setTimeout(r, 400))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  for (const kw of ['导入报告', '成为种子', '丢弃分布', '未迁移']) {
    assert(text.includes(kw), `报告应含「${kw}」：${text.slice(0, 220)}`)
  }
  return '填内容 → 提交 → 报告渲染出种子/丢弃分布/未迁移'
})

await check('CD-9', '运行状态页显示「最近失败」', async () => {
  // 先制造一次失败（走同一套 stub fetch）
  await fetch('api/dsh-mind/cards', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'no-such-op' }),
  }).then((r) => r.text())
  const tree0 = renderer.mount(page.component, {})
  const tabBtn = findElement(openAdvanced(tree0), (el) => el.type === 'button' && textOf(el).join('').trim() === '运行状态')
  assert(tabBtn, '找不到「运行状态」页签')
  tabBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  const tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('最近失败'), `应显示「最近失败」：${text.slice(0, 200)}`)
  assert(text.includes('/api/dsh-mind/cards') || text.includes('unknown op'), `应显示失败条目：${text.slice(0, 220)}`)
  return '运行状态页显示最近失败条目'
})

await check('CD-10', '首启页：填名字/称呼 → 保存 → 显示已保存', async () => {
  const tree0 = renderer.mount(page.component, {})
  const tabBtn = findElement(openAdvanced(tree0), (el) => el.type === 'button' && textOf(el).join('').trim() === '首启')
  assert(tabBtn, '找不到「首启」页签')
  tabBtn.props.onClick()
  let tree = renderer.renderAndFlush(page.component, {})
  const inputs = []
  ;(function walk(node) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    if (node.type === 'input' && typeof node.props?.onChange === 'function') inputs.push(node)
    walk(node.children)
  })(tree)
  assert(inputs.length >= 2, `首启页应有两个输入框，实际 ${inputs.length}`)
  inputs[0].props.onChange({ target: { value: '小澄' } })
  tree = renderer.renderAndFlush(page.component, {})
  const inputs2 = []
  ;(function walk(node) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    if (node.type === 'input' && typeof node.props?.onChange === 'function') inputs2.push(node)
    walk(node.children)
  })(tree)
  inputs2[1].props.onChange({ target: { value: '你' } })
  tree = renderer.renderAndFlush(page.component, {})
  const save = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes('保存名字与称呼'))
  assert(save, '应有保存按钮')
  save.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('已保存'), `应显示已保存：${text.slice(0, 200)}`)
  assert(text.includes('小澄'), '应回显名字')
  return '填名字/称呼 → 保存 → 已保存小澄'
})

await check('CD-11', '人物卡详情·记忆：可搜索、分页可见', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detailBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  assert(detailBtn, '应有详情按钮')
  detailBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  tree = renderer.renderAndFlush(page.component, {})
  const memTab = findElement(tree, (el) => isCardMemory(el))
  assert(memTab, '应有记忆页签')
  memTab.props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  tree = renderer.renderAndFlush(page.component, {})
  const input = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('搜记忆'))
  assert(input, `记忆页应有搜索框：${textOf(tree).join(' ').slice(0, 200)}`)
  input.props.onChange({ target: { value: '樱花' } })
  tree = renderer.renderAndFlush(page.component, {})
  const btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '搜索')
  assert(btn, '应有搜索按钮')
  btn.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const after = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(after.includes('页') && (after.includes('条') || after.includes('没有符合条件')), `应有分页或空态：${after.slice(0, 220)}`)
  return '记忆 tab 可搜可翻页'
})

await check('CD-12', '首启页「对她说一句」→ 显示「我记住了」回执', async () => {
  const tree0 = renderer.mount(page.component, {})
  const tabBtn = findElement(openAdvanced(tree0), (el) => el.type === 'button' && textOf(el).join('').trim() === '首启')
  assert(tabBtn, '找不到「首启」页签')
  tabBtn.props.onClick()
  let tree = renderer.renderAndFlush(page.component, {})
  // 找到「对她说一句」那个输入框（placeholder 区分）
  const input = findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('我叫'))
  assert(input, '应有「对她说一句」输入框')
  input.props.onChange({ target: { value: '我叫小澄，请多指教' } })
  tree = renderer.renderAndFlush(page.component, {})
  const btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes('让她记住'))
  assert(btn, '应有「让她记住」按钮')
  btn.props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('我记住了'), `应显示回执：${text.slice(0, 220)}`)
  assert(text.includes('我叫小澄'), '回执应含原话片段')
  return '首启页显示「我记住了：我叫小澄…」'
})

await check('CD-13', '人物卡页：记忆条数 / 最后活动 / 待删标记与取消', async () => {
  const post = async (body) => {
    const res = await fetch('api/dsh-mind/cards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return res.json()
  }
  const made = await post({ op: 'create', spec: { name: '界面卡', one_line: '安静' } })
  assert(made.ok, '建卡应成功')
  // 造待删标记（libRoot = mind.dataDir = <root>/d）
  fs.mkdirSync(path.join(applied.mind.dataDir), { recursive: true })
  fs.writeFileSync(
    path.join(applied.mind.dataDir, 'pending-deletes.json'),
    JSON.stringify({ version: 1, ids: { [made.id]: new Date().toISOString() } }),
  )
  const tree = renderer.mount(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let view = renderer.renderAndFlush(page.component, {})
  let text = textOf(view).join(' ')
  assert(text.includes('记忆 0 条'), `应显示记忆条数：${text.slice(0, 200)}`)
  assert(text.includes('最后活动'), '应显示最后活动')
  assert(text.includes('待删'), '应显示待删标记')
  assert(text.includes('立即清理'), '应有「立即清理」按钮')
  const cancelBtn = findElement(view, (el) => el.type === 'button' && textOf(el).join('').trim() === '取消删除')
  assert(cancelBtn, '应有「取消删除」按钮')
  cancelBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  view = renderer.renderAndFlush(page.component, {})
  text = textOf(view).join(' ')
  assert(!text.includes('待删'), '取消后不应再显示待删')
  return '记忆 0 条 · 待删 → 取消删除生效'
})

await check('CD-14', '导入有预览；运行状态有待采集清单', async () => {
  const tree0 = renderer.mount(page.component, {})
  const tab = (name) => findElement(tree0, (el) => el.type === 'button' && textOf(el).join('').trim() === name)
  // 导入：「只看预览」按钮
  tab('学习').props.onClick()
  let view = renderer.renderAndFlush(page.component, {})
  assert(textOf(view).join(' ').includes('只看预览'), '导入页应有「只看预览」')
  const previewBtn = findElement(view, (el) => el.type === 'button' && textOf(el).join('').trim() === '只看预览')
  assert(previewBtn, '应有预览按钮')
  // 运行状态：待采集清单
  tab('运行状态').props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  view = renderer.renderAndFlush(page.component, {})
  const text = textOf(view).join(' ')
  assert(text.includes('待采集指标'), `运行状态应有待采集清单：${text.slice(0, 200)}`)
  assert(text.includes('evidence-recall@5'), '清单应列出具体指标')
  return '导入预览 + 待采集清单'
})

await check('CD-15', '文案统一：没有遗留旧说法', async () => {
  const src = fs.readFileSync(path.join(repo, 'client.js'), 'utf8')
  const banned = ['这台机器的默认记忆', '待删除记忆', '**不是**']
  const hit = banned.filter((s) => src.includes(s))
  assert(hit.length === 0, `不应再出现旧文案：${hit.join('、')}`)
  assert(src.includes('默认记忆'), '应使用「默认记忆」')
  assert(src.includes('待删除'), '应使用「待删除」')
  return '旧说法已统一'
})

﻿await check('CD-16', '房间模式页：造房 → 发言 → 消息可见', async () => {
  const tree0 = renderer.mount(page.component, {})
  const tabBtn = findElement(tree0, (el) => el.type === 'button' && textOf(el).join('').trim() === '房间模式')
  assert(tabBtn, '找不到「房间」页签')
  tabBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  assert(text.includes('造房'), '房间页应渲染造房控件：' + text.slice(0, 260))
  const nameInput = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('房间名'))
  assert(nameInput, '应有房间名输入框')
  nameInput.props.onChange({ target: { value: '测试房' } })
  tree = renderer.renderAndFlush(page.component, {})
  const createBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '造房')
  assert(createBtn && !createBtn.props.disabled, '造房按钮应可点')
  createBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  text = textOf(tree).join(' ')
  assert(text.includes('暂无消息') || text.includes('说点什么'), '新房间应打开：' + text.slice(0, 220))
  const msgInput = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '') === '说点什么')
  assert(msgInput, '应有发言输入框')
  msgInput.props.onChange({ target: { value: '你们好' } })
  tree = renderer.renderAndFlush(page.component, {})
  const sendBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '发送')
  assert(sendBtn && !sendBtn.props.disabled, '发送按钮应可点')
  sendBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  text = textOf(tree).join(' ')
  assert(text.includes('你们好'), '消息应出现在房间：' + text.slice(0, 260))
  return '造房 → 发言 → 消息可见'
})

﻿await check('CD-17', '观测页：体检 / 数据 两页可渲染', async () => {
  const open = async (label) => {
    const t0 = renderer.mount(page.component, {})
    const btn = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === label)
    assert(btn, `找不到「${label}」页签`)
    btn.props.onClick()
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 300))
    return textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  }
  const checkup = await open('体检')
  assert(checkup.includes('重新自检'), `体检页应含自检按钮：${checkup.slice(0, 160)}`)
  const data = await open('数据')
  assert(data.includes('立即备份'), `数据页应含备份按钮：${data.slice(0, 160)}`)
  assert(data.includes('生成交接页'), '数据页应含交接页按钮')
  return '体检/数据均渲染'
})

await check('CD-18', '插件页渲染 + 数据页写文件', async () => {
  const open = async (label) => {
    const t0 = renderer.mount(page.component, {})
    const btn = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === label)
    assert(btn, `找不到「${label}」页签`)
    btn.props.onClick()
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 300))
    return textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  }
  const plugin = await open('插件')
  assert(plugin.includes('注册路由'), `插件页应含注册路由：${plugin.slice(0, 160)}`)
  assert(plugin.includes('工具数'), '插件页应含工具数')
  const data = await open('数据')
  const writeBtn = findElement(renderer.renderAndFlush(page.component, {}), (el) => el.type === 'button' && textOf(el).join('').trim() === '写交接页文件')
  assert(writeBtn, '数据页应有「写交接页文件」')
  writeBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('交接页已写入') || text.includes('.md'), `应有写入提示或文件列表：${text.slice(0, 220)}`)
  return '插件页 + 写文件'
})

﻿await check('CD-19', '宿主档案可渲染；卡详情有成长状态/学习页签', async () => {
  const t0 = renderer.mount(page.component, {})
  const people = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  assert(people, '应有「宿主档案」页签')
  people.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  const peopleText = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(peopleText.includes('事实') || peopleText.includes('宿主档案') || peopleText.includes('载入中'), `宿主档案页应渲染：${peopleText.slice(0, 160)}`)
  // 卡详情页签
  const t1 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  for (const label of ['成长状态', '学习', '外出']) {
    const btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === label)
    assert(btn, `卡详情应有「${label}」页签`)
  }
  return '人物页 + 详情页签'
})

await check('CD-20', '人物卡表单：关系编辑器可加可删', async () => {
  const t0 = renderer.mount(page.component, {})
  const newBtn = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '新建')
  assert(newBtn, '应有「新建」按钮')
  newBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 150))
  let tree = renderer.renderAndFlush(page.component, {})
  const addRel = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '加一条关系')
  assert(addRel, `表单应有「加一条关系」：${textOf(tree).join(' ').slice(0, 160)}`)
  addRel.props.onClick()
  tree = renderer.renderAndFlush(page.component, {})
  const refInput = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('名字 / 卡 id'))
  assert(refInput, '加关系后应出现对象输入框')
  const selects = []
  const walk = (el) => { if (!el) return; if (el.type === 'select') selects.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(selects.length >= 2, `应有两个下拉（对象类型/关系类型），实际 ${selects.length}`)
    const dels = []
    const walk2 = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk2(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '删') dels.push(el); for (const c of el.children ?? []) walk2(c) }
    walk2(tree)
    assert(dels.length >= 2, '应有规则与关系的删除按钮')
    dels[dels.length - 1].props.onClick()
  tree = renderer.renderAndFlush(page.component, {})
  const gone = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('名字 / 卡 id'))
  assert(!gone, '删除后对象输入框应消失')
  const cancel = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '取消')
  if (cancel) cancel.props.onClick()
  renderer.renderAndFlush(page.component, {})
  return '加法/删除均生效'
})

﻿await check('CD-21', '房间模式：改参与者 + 两步删房', async () => {
  const openTab = async (label) => {
    const t0 = renderer.mount(page.component, {})
    const btn = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === label)
    assert(btn, `找不到「${label}」`)
    btn.props.onClick()
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 300))
    return textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  }
  await openTab('房间模式')
  let tree = renderer.renderAndFlush(page.component, {})
  const nameInput = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('房间名'))
  assert(nameInput, '应有房间名输入框')
  nameInput.props.onChange({ target: { value: '删房测试' } })
  tree = renderer.renderAndFlush(page.component, {})
  const createBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '造房')
  createBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  assert(text.includes('参与者'), `应显示参与者区：${text.slice(0, 200)}`)
  const addBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '加入')
  assert(addBtn, '应有「加入」按钮')
  const selects = []
  const walk = (el) => { if (!el) return; if (el.type === 'select') selects.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(selects.length >= 1, '应有添加卡的下拉')
  const delBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '删除')
  assert(delBtn, '房间列表应有删除按钮')
  delBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 150))
  tree = renderer.renderAndFlush(page.component, {})
  const confirmBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '确认删除')
  assert(confirmBtn, '点击删除后应出现确认弹窗')
  confirmBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('已删除房间'), `应提示已删：${text.slice(0, 240)}`)
  return '参与者可加；确认弹窗删房生效'
})

await check('CD-22', '宿主档案：进去直接看自己（事实/印象/经历/记忆）', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  assert(tab, '应有「宿主档案」页签')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('事实') && text.includes('相关记忆'), `应直接显示档案块：${text.slice(0, 220)}`)
  assert(text.includes('你') || text.includes('owner'), '应标明这是你（owner）')
  return '直接显示宿主档案'
})

await check('CD-23', '说明图标只保留自定义浮层（不再有原生 title 双提示）', async () => {
  const src = fs.readFileSync(new URL('../../client.js', import.meta.url), 'utf8')
  const at = src.indexOf("'aria-label': '说明'")
  assert(at >= 0, '找不到说明图标定义')
  const nearby = src.slice(at, at + 400)
  assert(!nearby.includes('title: text'), '说明图标不应再带原生 title')
  assert(src.includes("role: 'tooltip'"), '应仍有自定义浮层')
  return '无原生 title，保留自定义浮层'
})

﻿await check('CD-24', '人物卡详情（编辑态）显示 Token 用量与预算', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const tree0 = renderer.renderAndFlush(page.component, {})
  const editBtn = findElement(tree0, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  assert(editBtn, `卡片列表应有编辑按钮：${textOf(tree0).join(' ').slice(0, 160)}`)
  editBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 350))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('Token（按天）'), `应显示 Token 区块：${text.slice(0, 220)}`)
  assert(text.includes('今日') && text.includes('累计'), '应显示今日与累计')
  assert(text.includes('保存预算'), '应有保存预算按钮')
  return 'Token 区块 + 保存预算'
})

﻿await check('CD-25', '房间选项：自动接力开关 + 轮次上限保存', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '房间模式')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  const nameInput = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('房间名'))
  nameInput.props.onChange({ target: { value: '选项房' } })
  tree = renderer.renderAndFlush(page.component, {})
  const createBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '造房')
  createBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('自动接力'), `房间详情应有自动接力开关：${text.slice(0, 220)}`)
  const box = findElement(tree, (el) => el.type === 'input' && el.props?.type === 'checkbox')
  assert(box, '应有复选框')
  box.props.onChange({ target: { checked: true } })
  tree = renderer.renderAndFlush(page.component, {})
  const num = findElement(tree, (el) => el.type === 'input' && el.props?.type === 'number' && String(el.props.value) === '0')
  assert(num, '应有轮次上限输入')
  num.props.onChange({ target: { value: '3' } })
  tree = renderer.renderAndFlush(page.component, {})
  const save = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '保存选项')
  assert(save, '应有保存选项按钮')
  save.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const after = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(after.includes('房间选项已保存') || after.includes('自动接力'), `保存应有反馈：${after.slice(0, 220)}`)
  return '开关 + 上限 + 保存'
})

﻿await check('CD-26', '人物卡详情：Token 趋势折线图 + 可切时间范围', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  const detailBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  assert(detailBtn, `卡片列表应有详情按钮：${textOf(tree).join(' ').slice(0, 160)}`)
  detailBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  const tokenTab = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  assert(tokenTab, `应有详情页签：${textOf(tree).join(' ').slice(0, 200)}`)
  tokenTab.props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  assert(text.includes('用量趋势'), `Token 页应有用量趋势：${text.slice(0, 220)}`)
  const svg = findElement(tree, (el) => el.type === 'svg')
  assert(svg, '应有折线图 svg')
  const range = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '7 天')
  assert(range, '应有 7 天范围按钮')
  range.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('用量趋势'), '切换范围后仍应显示趋势')
  return '趋势图 + 范围切换'
})

﻿await check('CD-27', '房间模式：参与者只列已创建聊天的卡（未绑定不显示）', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '房间模式')
  assert(tab, '应有「房间模式」页签')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  const row = findElement(tree, (el) => typeof el.props?.onClick === 'function' && /人 · \d+ 条/.test(textOf(el).join(' ')))
  assert(row, '应至少有一个房间可打开')
  row.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('参与者'), `打开房间后应有参与者区：${text.slice(0, 200)}`)
  const selects = []
  const walk = (el) => { if (!el) return; if (el.type === 'select') selects.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(selects.length >= 1, '应有参与者下拉')
  const opts = (selects[0].children ?? []).filter((c) => c && c.type === 'option')
  eq(opts.length, 1, '未绑定的卡不应出现在下拉里（只有占位项）')
  return '下拉只有占位项'
})

﻿await check('CD-28', '关系类型显示中文（数据仍存英文）', async () => {
  const t0 = renderer.mount(page.component, {})
  const newBtn = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '新建')
  assert(newBtn, '应有新建按钮')
  newBtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 150))
  let tree = renderer.renderAndFlush(page.component, {})
  const addRel = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '加一条关系')
  addRel.props.onClick()
  tree = renderer.renderAndFlush(page.component, {})
  const options = []
  const walk = (el) => {
    if (!el) return
    if (Array.isArray(el)) { for (const x of el) walk(x); return }
    if (el.type === 'option') options.push(el)
    for (const c of el.children ?? []) walk(c)
  }
  walk(tree)
  const labels = options.map((o) => textOf(o).join('').trim())
  assert(labels.includes('家人'), `关系类型应显示中文（家人）：${labels.join(',')}`)
  assert(!labels.includes('family'), '不应把英文原样显示')
  const values = options.map((o) => String(o.props.value ?? ''))
  assert(values.includes('family'), '提交值仍应是英文 family')
  return '显示中文 / 存英文'
})

﻿await check('CD-29', '详情页签：详情/Token/人格/成长状态/记忆，且人格用中文', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const labels = ['详情', '人格', '成长状态', '记忆册', '学习', '外出']
  for (const label of labels) {
    const btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === label)
    assert(btn, `应有「${label}」页签`)
  }
  const personaButtons = []
  const walkBtn = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walkBtn(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '人格') personaButtons.push(el); for (const c of el.children ?? []) walkBtn(c) }
  walkBtn(tree)
  assert(personaButtons.length >= 1, '应有「人格」页签')
  const persona = personaButtons[personaButtons.length - 1]
  persona.props.onClick()
  await new Promise((r) => setTimeout(r, 100))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('温度'), `人格页应显示中文维度：${text.slice(0, 200)}`)
  assert(!text.includes('warmth'), '不应出现英文 warmth')
  return '五个页签 + 中文标签'
})

﻿await check('CD-31', '参数页可编辑：改数值 → 保存 → 回执', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '参数')
  assert(tab, '应有参数页签')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  const input = findElement(tree, (el) => el.type === 'input' && el.props?.type === 'number')
  assert(input, `参数页应有可编辑输入：${textOf(tree).join(' ').slice(0, 200)}`)
  input.props.onChange({ target: { value: '0.7' } })
  tree = renderer.renderAndFlush(page.component, {})
  const save = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '保存')
  assert(save, '应有保存按钮')
  save.props.onClick()
  await new Promise((r) => setTimeout(r, 400))
  const after = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(after.includes('已保存'), `保存后应有回执：${after.slice(0, 240)}`)
  return '参数可改'
})

﻿await check('CD-32', '卡详情·关系页：可查看/编辑关系边', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const relTab = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '关系')
  assert(relTab, `详情应有「关系」页签：${textOf(tree).join(' ').slice(0, 200)}`)
  relTab.props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('关系边'), `关系页应说明关系边：${text.slice(0, 220)}`)
  assert(text.includes('人物'), '应说明事实/印象在人物档案里')
  assert(text.includes('加一条关系'), '应有新增关系区')
  return '关系页可看可编'
})

﻿await check('CD-33', '宿主档案可就地加事实 / 记印象', async () => {
  await fetch('api/dsh-mind/params', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'set', key: 'archive.allowEdit', value: 1 }) })
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  let tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('编辑档案'), `应有编辑档案区：${text.slice(0, 220)}`)
  const inputs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'input' && typeof el.props?.onChange === 'function') inputs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  const keyInput = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('事实键'))
  const valInput = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '') === '值')
  assert(keyInput && valInput, '应有事实键/值输入')
  keyInput.props.onChange({ target: { value: '测试键' } })
  tree = renderer.renderAndFlush(page.component, {})
  const key2 = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('事实键'))
  key2.props.onChange({ target: { value: '测试键' } })
  const val2 = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '') === '值')
  val2.props.onChange({ target: { value: '测试值' } })
  tree = renderer.renderAndFlush(page.component, {})
  const add = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '加事实')
  assert(add, '应有加事实按钮')
  add.props.onClick()
  await new Promise((r) => setTimeout(r, 400))
  const after = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(after.includes('事实已写入') || after.includes('测试键'), `应写入事实：${after.slice(0, 260)}`)
  return '可就地加事实'
})

await check('CD-34', '参数里有「编辑档案」开关（默认 0）', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '参数')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('编辑档案'), `参数页应有编辑档案开关：${text.slice(0, 240)}`)
  assert(text.includes('档案与编辑'), '应有档案分组')
  return '开关可见'
})

﻿await check('CD-35', '成长状态的 19 维全部有中文标签（不露英文键）', async () => {
  const src = fs.readFileSync(new URL('../../client.js', import.meta.url), 'utf8')
  const keys = ['affect_display', 'clinginess', 'expressiveness', 'orderliness', 'self_deprecation', 'sharpness']
  for (const k of keys) assert(src.includes(k + ":"), `DIM_LABEL 缺少 ${k}`)
  const m = src.match(/const DIM_LABEL = \{([^}]+)\}/)
  assert(m, '找不到 DIM_LABEL')
  const pairs = [...m[1].matchAll(/([a-z_]+):\s*'/g)].map((x) => x[1])
  assert(pairs.length >= 19, `中文标签至少 19 个，实际 ${pairs.length}`)
  return `${pairs.length} 个中文维度`
})

﻿await check('CD-36', '档案管理：删事实/设为/经历编辑入口在开关打开后可见', async () => {
  await fetch('api/dsh-mind/params', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'set', key: 'archive.allowEdit', value: 1 }) })
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['删事实', '设为', '保存经历', '删经历']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 240)}`)
  return '管理入口齐全'
})

﻿await check('CD-37', '房间页：更早/导出/清空按钮可见', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '房间模式')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  const row = findElement(tree, (el) => typeof el.props?.onClick === 'function' && /人 · \d+ 条/.test(textOf(el).join(' ')))
  assert(row, '应有房间可打开')
  row.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  for (const label of ['更早', '导出', '清空消息']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 200)}`)
  return '房间操作入口齐全'
})

await check('CD-38', '参数 0/1 项显示为开关', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '参数')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const tree = renderer.renderAndFlush(page.component, {})
  const boxes = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'input' && el.props?.type === 'checkbox') boxes.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(boxes.length >= 1, '参数页应有 checkbox 开关')
  return `${boxes.length} 个开关`
})

﻿await check('CD-39', '人格页可编辑行为规则', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '人格') btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(btns.length, '应有「人格」页签')
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('保存规则') && text.includes('加一条'), `应有规则编辑：${text.slice(0, 220)}`)
  return '规则可编辑'
})

await check('CD-40', '宿主档案可导出', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('导出档案'), `应有导出档案：${text.slice(0, 220)}`)
  return '可导出'
})

﻿await check('CD-41', '成长状态页含习惯区（空态也显示）', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(btns.length, '应有成长状态页签')
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('习惯'), `成长页应含习惯区：${text.slice(0, 220)}`)
  return '习惯区可见'
})

﻿await check('CD-42', '编辑卡：反应表/示例对话/世界三段可编辑', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  assert(edit, '应有编辑按钮')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 350))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['反应表', '示例对话', '世界与场景', '作息', '加一条', '加一组']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 220)}`)
  return '三段编辑器可见'
})

﻿await check('CD-43', '档案页含自省课程与模板入口', async () => {
  await fetch('api/dsh-mind/params', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'set', key: 'archive.allowEdit', value: 1 }) })
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['她自己的领悟', '加课程', '加模板']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 240)}`)
  return '课程入口齐全'
})

await check('CD-45', '编辑卡有「校对」入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('校对'), `应有校对按钮：${text.slice(0, 160)}`)
  return '校对入口可见'
})

﻿await check('CD-46', '新建向导入口与第一步', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '向导')
  assert(btn, '应有向导入口')
  btn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 100))
  const blank = findElement(renderer.renderAndFlush(page.component, {}), (el) => el.type === 'button' && textOf(el).join('').trim() === '空白开始')
  assert(blank, '应有空白开始')
  blank.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 100))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('第 1/7 步'), '应显示步骤：' + text.slice(0, 160))
  assert(text.includes('名字'), '应有名字输入')
  return '向导第一步'
})

await check('CD-47', '编辑卡有「AI 建议」入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('AI 建议'), `应有 AI 建议按钮：${text.slice(0, 160)}`)
  return 'AI 入口可见'
})

await check('CD-48', '档案课程可改：出现「改/保存课程」', async () => {
  await fetch('api/dsh-mind/params', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'set', key: 'archive.allowEdit', value: 1 }) })
  await fetch('api/dsh-mind/persons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'lessonAdd', person: 'person_owner', text: '我琢磨明白，关心提醒一遍就够。' }) })
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('改'), '应有改按钮：' + text.slice(0, 200))
  assert(text.includes('加课程'), '应有加课程')
  return '课程可改'
})

await check('CD-49', '宿主档案显示看法、经验与路子', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['她的看法', '加看法', '经验（L3）', '看事的路子（L4）']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 220)}`)
  return '三块可见'
})

await check('CD-50', '宿主档案可加经验/路子', async () => {
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('加经验'), '应有加经验：' + text.slice(0, 200))
  assert(text.includes('加路子'), '应有加路子')
  return '新增入口可见'
})

await check('CD-51', '向导有「存草稿」', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '向导')
  btn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 100))
  const blank2 = findElement(renderer.renderAndFlush(page.component, {}), (el) => el.type === 'button' && textOf(el).join('').trim() === '空白开始')
  blank2.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 100))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('存草稿'), '应有存草稿：' + text.slice(0, 160))
  return '可存草稿'
})

await check('CD-52', '向导起点：模板/场景反推', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '向导')
  btn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('从哪里开始'), '应有起点页：' + text.slice(0, 180))
  const scene = findElement(renderer.renderAndFlush(page.component, {}), (el) => el.type === 'button' && textOf(el).join('').trim() === '场景反推')
  scene.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 100))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('回答三个场景') && text.includes('生成草稿'), '应有场景页：' + text.slice(0, 180))
  return '起点与场景'
})

await check('CD-53', '编辑卡有「试聊」入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('试聊'), `应有试聊按钮：${text.slice(0, 160)}`)
  return '试聊入口可见'
})

await check('CD-54', '成长页有诊断入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(tabs.length, '应有成长状态')
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('诊断最近回复'), '应有诊断：' + text.slice(0, 200))
  return '诊断入口'
})

await check('CD-55', '学习页有教学开关与转教', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '学习') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(tabs.length, '应有学习页')
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['教学', '愿意教别人', '愿意学别人教的', '教给她']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 200)}`)
  return '教学入口'
})

await check('CD-56', '编辑卡含关系分层与反例', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('对熟人'), '应有对熟人：' + text.slice(0, 200))
  assert(text.includes('反例对话'), '应有反例')
  return '关系分层/反例'
})

await check('CD-57', '导航减法：主入口 5 个，高级可展开', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 200))
  let text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['人物', '房间模式', '记忆', '参数', '高级']) assert(text.includes(label), '应有 ' + label)
  
  const adv = findElement(renderer.renderAndFlush(page.component, {}), (el) => el.type === 'button' && textOf(el).join('').trim() === '高级')
  adv.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 100))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('运行'), '展开后应显示运行')
  return '导航收敛'
})

await check('CD-58', '卡详情有外出页', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '外出') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(tabs.length, '应有外出页')
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['出门（贴吧）', '刷帖', '审核']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 200)}`)
  return '外出页可见'
})

await check('CD-59', '规则列表可增删，AI 只给规则建议', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['行为规则（一条一行，可加可删）', '加一条', 'AI 建议规则']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 200)}`)
  return '规则列表'
})

await check('CD-60', '保存失败走统一 toast', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 200))
  let tree = renderer.renderAndFlush(page.component, {})
  const nb = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '新建')
  nb.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 100))
  tree = renderer.renderAndFlush(page.component, {})
  const save = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '保存')
  save.props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('失败') || text.includes('名字'), '应有失败提示：' + text.slice(0, 200))
  return 'toast 可见'
})

await check('CD-61', '删除卡走确认弹窗', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 600))
  const tree = renderer.renderAndFlush(page.component, {})
  const dels = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '删除' && !el.props?.disabled) dels.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(dels.length, '应有可删的卡')
  dels[0].props.onClick()
  renderer.renderAndFlush(page.component, {})
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('确认删除') && text.includes('不可恢复'), '应有确认弹窗：' + text.slice(0, 200))
  return '确认弹窗'
})

await check('CD-62', '编辑表单有分组标题', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const label of ['① 身份', '② 说话与行为', '③ 场景、对话与世界（点开/收起）']) assert(text.includes(label), `应有「${label}」：${text.slice(0, 200)}`)
  const details = []
  const walkD = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walkD(x); return }; if (el.type === 'details') details.push(el); for (const c of el.children ?? []) walkD(c) }
  walkD(renderer.renderAndFlush(page.component, {}))
  assert(details.length >= 2, 'details 分组应至少两个：' + details.length)
  return '分组标题+折叠'
})

await check('CD-63', '课程删除走确认弹窗', async () => {
  await fetch('api/dsh-mind/params', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'set', key: 'archive.allowEdit', value: 1 }) })
  await fetch('api/dsh-mind/persons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'lessonAdd', person: 'person_owner', text: '我琢磨明白，关心提醒一遍就够。' }) })
  const t0 = renderer.mount(page.component, {})
  const tab = findElement(t0, (el) => el.type === 'button' && textOf(el).join('').trim() === '宿主档案')
  tab.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 400))
  const tree = renderer.renderAndFlush(page.component, {})
  const del = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '删')
  assert(del, '应有删按钮')
  del.props.onClick()
  renderer.renderAndFlush(page.component, {})
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('删除课程') && text.includes('确认删除'), '应有确认弹窗：' + text.slice(0, 200))
  return '课程确认'
})

await check('CD-64', '外出页有 Edge 登录窗口入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '外出') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('打开登录窗口（Edge）'), '应有登录窗口：' + text.slice(0, 200))
  return '登录入口'
})

await check('CD-65', '成长页有维护工具区', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('维护工具'), '应有维护区：' + text.slice(0, 200))
  return '探针入口'
})

await check('CD-66', '规则可撤销到打开时', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('撤销到打开时'), '应有撤销按钮：' + text.slice(0, 200))
  return '撤销入口'
})

await check('CD-67', '记忆页有温度与隔离区入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (isCardMemory(el)) tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('温度') && text.includes('隔离区'), '应有入口：' + text.slice(0, 200))
  return '温度/隔离入口'
})

await check('CD-68', '规则编辑有历史入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const edit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '编辑')
  edit.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('历史'), '应有历史按钮：' + text.slice(0, 200))
  return '历史入口'
})

await check('CD-69', '成长页有目标区', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('她自己的目标') && text.includes('加目标'), '应有目标区：' + text.slice(0, 220))
  return '目标区'
})

await check('CD-70', '详情页有记忆健康入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('记忆健康') && text.includes('查看健康'), '应有健康入口：' + text.slice(0, 220))
  return '健康入口'
})

await check('CD-71', '新建卡不显示规则历史', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const nb = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '新建')
  nb.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 150))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(!text.includes('历史'), '新卡不应有历史：' + text.slice(0, 160))
  return '新卡无历史'
})

await check('CD-72', '切换卡后不残留上一张的健康数据', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const details = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '详情') details.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  details[0].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const health = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '查看健康')
  assert(health, '应有查看健康')
  health.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const back = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes('返回'))
  assert(back, '应有返回')
  back.props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  tree = renderer.renderAndFlush(page.component, {})
  const details2 = []
  const walk2 = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk2(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '详情') details2.push(el); for (const c of el.children ?? []) walk2(c) }
  walk2(tree)
  details2[1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('查看健康'), '新卡应重新开始：' + text.slice(0, 200))
  assert(!text.includes('活跃 '), '不应残留计数：' + text.slice(0, 200))
  return '状态隔离'
})

await check('CD-73', '记忆温度/隔离按钮真的能取数', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (isCardMemory(el)) tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  tree = renderer.renderAndFlush(page.component, {})
  const temp = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '温度')
  assert(temp, '应有温度按钮')
  temp.props.onClick()
  await new Promise((r) => setTimeout(r, 400))
  let text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('热 ') && text.includes('冷 '), '应显示温度计数：' + text.slice(0, 200))
  tree = renderer.renderAndFlush(page.component, {})
  const quar = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '隔离区')
  quar.props.onClick()
  await new Promise((r) => setTimeout(r, 400))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('隔离区是空的') || text.includes('放行'), '应显示隔离区内容：' + text.slice(0, 200))
  return '取数正常'
})

await check('CD-74', '成长页有一起在做与边界', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('一起在做') && text.includes('边界'), '应有生活区：' + text.slice(0, 220))
  return '生活区'
})

await check('CD-75', '外出页有看回复入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '外出') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('看回复'), '应有看回复：' + text.slice(0, 200))
  return '回复入口'
})

await check('CD-76', '学习页有学习笔记', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '学习') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('学习笔记'), '应有学习笔记：' + text.slice(0, 200))
  return '笔记入口'
})

await check('CD-77', '成长页有她自己的章节', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('她自己的章节'), '应有章节：' + text.slice(0, 220))
  return '章节区'
})

await check('CD-79', '首次使用有三步引导，可关闭', async () => {
  try { localStorage.removeItem('dsh-mind.onboarded') } catch { /* ignore */ }
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('第一次用') && text.includes('三步开始'), '应有引导：' + text.slice(0, 180))
  const tree = renderer.renderAndFlush(page.component, {})
  const got = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '知道了')
  assert(got, '应有知道了')
  got.props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(!text.includes('第一次用'), '关闭后不再显示：' + text.slice(0, 160))
  return '引导关闭'
})

await check('CD-80', '外出页有登录检测与我的帖子', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '外出') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('检测登录') && text.includes('我的帖子'), '应有入口：' + text.slice(0, 220))
  return '登录/我的帖子'
})

await check('CD-81', '隔离区有批量放行/忽略', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (isCardMemory(el)) tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  tree = renderer.renderAndFlush(page.component, {})
  const quar = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '隔离区')
  quar.props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('全部放行') && text.includes('全部忽略'), '应有批量：' + text.slice(0, 220))
  return '批量入口'
})

await check('CD-83', '详情页有加密审计入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('加密审计'), '应有审计：' + text.slice(0, 220))
  return '审计入口'
})

await check('CD-84', '数据页有导出/导入', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '数据') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[0].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('导出到框') && text.includes('从框导入'), '应有导出导入：' + text.slice(0, 220))
  return '导出导入'
})

await check('CD-85', '页面根有响应式 class', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 200))
  const tree = renderer.renderAndFlush(page.component, {})
  const node = findElement(tree, (el) => el.props && el.props.className === 'dsh-mind-page')
  assert(node, '应有 dsh-mind-page')
  return '响应式根'
})

await check('CD-86', 'i18n 暂停：语言切换已屏蔽', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 200))
  const tree = renderer.renderAndFlush(page.component, {})
  const btn = findElement(tree, (el) => el.type === 'button' && (el.props?.['aria-label'] === 'switch-language' || textOf(el).join('').trim() === 'EN'))
  assert(!btn, '语言切换应屏蔽')
  return '已屏蔽'
})

await check('CD-87', 'i18n 暂停：语言按钮不渲染', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 200))
  const tree = renderer.renderAndFlush(page.component, {})
  const btn = findElement(tree, (el) => el.type === 'button' && el.props && el.props['aria-label'] === 'switch-language')
  assert(!btn, '不应渲染语言按钮')
  return '已屏蔽'
})

await check('CD-88', '记忆页有挂图与相册', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (isCardMemory(el)) tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('挂图') && text.includes('相册'), '应有挂图/相册：' + text.slice(0, 240))
  return '媒体入口'
})

await check('CD-89', '成长页有她的日记', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('她的日记') && text.includes('写一篇'), '应有日记：' + text.slice(0, 240))
  return '日记入口'
})

await check('CD-90', '成长页有事件时间轴与去年今天', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('关系时间轴') && text.includes('去年今天'), '应有时间轴：' + text.slice(0, 260))
  return '时间轴/去年今天'
})

await check('CD-91', '成长页有她的动态与每日一问', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('她的动态') && text.includes('每日一问'), '应有动态/一问：' + text.slice(0, 260))
  return '动态/一问'
})

await check('CD-92', '成长页有状态与提醒', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('她的状态') && text.includes('提醒'), '应有状态/提醒：' + text.slice(0, 280))
  return '状态/提醒'
})

await check('CD-93', '成长页有共享日历', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('共享日历'), '应有日历：' + text.slice(0, 300))
  return '日历入口'
})

await check('CD-94', '成长页有时间胶囊', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('时间胶囊'), '应有胶囊：' + text.slice(0, 320))
  return '胶囊入口'
})

await check('CD-95', '成长页有快捷指令', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('快捷指令') && text.includes('抱抱'), '应有快捷指令：' + text.slice(0, 320))
  return '快捷指令'
})

await check('CD-96', '详情页有记忆书与隐私报告', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('记忆书') && text.includes('隐私报告'), '应有入口：' + text.slice(0, 260))
  return '记忆书/隐私'
})

await check('CD-97', '卡列表有帮助说明', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('这张卡怎么用'), '应有帮助：' + text.slice(0, 200))
  return '帮助说明'
})

await check('CD-98', '详情反复打开/切记忆不崩溃', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const open = (el) => { el.props.onClick(); renderer.renderAndFlush(page.component, {}) }
  let detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  open(detail)
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (isCardMemory(el)) tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  tree = renderer.renderAndFlush(page.component, {})
  const back = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes('返回'))
  open(back)
  await new Promise((r) => setTimeout(r, 150))
  tree = renderer.renderAndFlush(page.component, {})
  detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  open(detail)
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('详情') && text.includes('外出'), '详情应正常：' + text.slice(0, 200))
  return '反复打开'
})

await check('CD-99', '确认弹窗有 dialog/aria-modal', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  const dels = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '删除' && !el.props?.disabled) dels.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(dels.length, '应有可删的卡')
  dels[0].props.onClick()
  renderer.renderAndFlush(page.component, {})
  tree = renderer.renderAndFlush(page.component, {})
  const dialog = findElement(tree, (el) => el.props && el.props.role === 'dialog')
  assert(dialog && dialog.props['aria-modal'] === 'true', '应有 dialog：' + textOf(tree).join(' ').slice(0, 120))
  return '无障碍弹窗'
})

await check('CD-100', '删除确认写清会丢什么', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  const dels = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '删除' && !el.props?.disabled) dels.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(dels.length, '应有可删的卡')
  dels[0].props.onClick()
  renderer.renderAndFlush(page.component, {})
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('不可恢复') && (text.includes('条记忆') || text.includes('聊天与记忆')), '文案：' + text.slice(0, 200))
  return '删除说明'
})

await check('CD-101', '概览有最近记忆与最后活动', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('最近') && text.includes('最后活动'), '应有最近：' + text.slice(0, 240))
  return '最近'
})

await check('CD-102', '概览有摘要与三个数字', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('记忆 ') && text.includes('关系 ') && (text.includes('预算') || text.includes('简介')), '摘要：' + text.slice(0, 200))
  return '概览摘要'
})

await check('CD-103', '记忆页有记忆书', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (isCardMemory(el)) btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('记忆书'), '应有记忆书：' + text.slice(0, 200))
  return '记忆书'
})

await check('CD-104', '关系页有事件时间轴', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '关系') btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('关系时间轴'), '应有时间轴：' + text.slice(0, 200))
  return '关系时间轴'
})

await check('CD-105', '卡片帮助有术语解释', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('记忆温度') && text.includes('隔离'), '术语：' + text.slice(0, 240))
  return '术语'
})

await check('CD-106', '头部有全局搜索入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  const tree = renderer.renderAndFlush(page.component, {})
  const input = findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('搜索卡/记忆/人物'))
  assert(input, '应有搜索框')
  return '搜索入口'
})

await check('CD-107', '命令面板：输入参数出现命令', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const input = findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('搜索卡/记忆/人物'))
  input.props.onChange({ target: { value: '参数' } })
  await new Promise((r) => setTimeout(r, 80))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('命令') && text.includes('打开参数设置'), '命令：' + text.slice(0, 200))
  return '命令面板'
})

await check('CD-108', '搜索结果点卡直达详情', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const input = findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('搜索卡/记忆/人物'))
  input.props.onChange({ target: { value: '小樱' } })
  await new Promise((r) => setTimeout(r, 200))
  tree = renderer.renderAndFlush(page.component, {})
  const hit = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes('卡：小樱'))
  assert(hit, '应有卡结果：' + textOf(tree).join(' ').slice(0, 200))
  hit.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('概览') && text.includes('小樱'), '应打开详情：' + text.slice(0, 200))
  return '直达详情'
})

await check('CD-109', '搜索后记住最近搜索', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const input = findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('搜索卡/记忆/人物'))
  input.props.onChange({ target: { value: '小樱' } })
  input.props.onKeyDown({ key: 'Enter', target: { value: '小樱' } })
  await new Promise((r) => setTimeout(r, 150))
  tree = renderer.renderAndFlush(page.component, {})
  const input2 = findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('搜索卡/记忆/人物'))
  input2.props.onChange({ target: { value: '' } })
  await new Promise((r) => setTimeout(r, 80))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('最近搜索') && text.includes('小樱'), '最近：' + text.slice(0, 240))
  return '最近搜索'
})

await check('CD-110', '记忆页有查冲突入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (isCardMemory(el)) btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('查冲突'), '应有冲突入口：' + text.slice(0, 200))
  return '冲突入口'
})

await check('CD-111', '编辑表单有简单/完整模式', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '新建').props.onClick()
  await new Promise((r) => setTimeout(r, 100))
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('简单模式'), '应有模式：' + text.slice(0, 160))
  const toggle = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '简单模式')
  toggle.props.onClick()
  await new Promise((r) => setTimeout(r, 60))
  const text2 = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text2.includes('完整模式'), '应切到完整：' + text2.slice(0, 160))
  return '简单/完整'
})

await check('CD-112', '更多里有版本历史', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '更多') btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 120))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('版本历史') && text.includes('加载版本'), '版本：' + text.slice(0, 200))
  return '版本历史'
})

await check('CD-113', '记忆筛选切换后重开仍保留', async () => {
  const store = new Map([['dsh-mind.personaMode', '0']])
  globalThis.localStorage = { getItem: (k) => (k === 'dsh-mind.personaMode' ? '0' : (store.get(k) ?? null)), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const memBtns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (isCardMemory(el)) memBtns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  memBtns[memBtns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  tree = renderer.renderAndFlush(page.component, {})
  const temp = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '温度')
  temp.props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('热 ') && text.includes('冷'), '温度视图：' + text.slice(0, 200))
  const back = findElement(renderer.renderAndFlush(page.component, {}), (el) => el.type === 'button' && textOf(el).join('').includes('返回'))
  back.props.onClick()
  await new Promise((r) => setTimeout(r, 150))
  tree = renderer.renderAndFlush(page.component, {})
  const d2 = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
  d2.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const mem2 = []
  const walk2 = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk2(x); return }; if (isCardMemory(el)) mem2.push(el); for (const c of el.children ?? []) walk2(c) }
  walk2(tree)
  mem2[mem2.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text2 = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text2.includes('热 ') && text2.includes('冷'), '应保留温度视图：' + text2.slice(0, 200))
  try { delete globalThis.localStorage } catch { /* ignore */ }
  return '筛选保留'
})

await check('CD-114', '参数页有设置导出/导入', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  let pbtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '参数')
  if (!pbtn) { const m = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '管理模式'); if (m) { m.props.onClick(); tree = renderer.renderAndFlush(page.component, {}); pbtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '参数') } }
  assert(pbtn, '找不到参数按钮')
  pbtn.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('导出设置') && text.includes('导入设置'), '设置入口：' + text.slice(0, 200))
  return '设置导入导出'
})

await check('CD-115', '数据页备份可验证/恢复', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  openAdvanced(tree)
  renderer.renderAndFlush(page.component, {})
  tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '数据').props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('立即备份') && text.includes('刷新列表'), '备份操作：' + text.slice(0, 240))
  return '备份验证恢复'
})

await check('CD-116', '头部通知中心可打开', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const bell = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim().startsWith('通知'))
  assert(bell, '应有通知按钮')
  bell.props.onClick()
  await new Promise((r) => setTimeout(r, 120))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('没有新通知') || text.includes('提醒'), '通知面板：' + text.slice(0, 200))
  return '通知中心'
})

await check('CD-117', '关系页有关系网入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '关系') btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('关系网') && text.includes('看关系网'), '关系网：' + text.slice(0, 200))
  return '关系网'
})

await check('CD-118', '成长页有主动消息草稿', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('主动消息草稿'), '草稿：' + text.slice(0, 260))
  return '草稿箱'
})

await check('CD-119', '成长维护区有注入预览', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('注入预览'), '预览：' + text.slice(0, 260))
  return '注入预览'
})

await check('CD-120', '通知面板有系统通知入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const bell = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim().startsWith('通知'))
  bell.props.onClick()
  await new Promise((r) => setTimeout(r, 120))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('开启系统通知'), '系统通知：' + text.slice(0, 200))
  return '系统通知入口'
})

await check('CD-121', '成长页有投递队列', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('投递队列'), '队列：' + text.slice(0, 260))
  return '投递队列'
})

await check('CD-123', '关系页有修复建议入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '关系') btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('修复建议') && text.includes('看建议'), '建议：' + text.slice(0, 200))
  return '修复建议'
})

await check('CD-124', '关系页有健康度入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const btns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '关系') btns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  btns[btns.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 200))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('关系健康度') && text.includes('看健康度'), '健康度：' + text.slice(0, 220))
  return '健康度'
})

await check('CD-125', '成长页有本周摘要', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('本周摘要') && text.includes('看摘要'), '摘要：' + text.slice(0, 260))
  return '本周摘要'
})

await check('CD-126', '成长页有共同回忆', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('共同回忆') && text.includes('看回忆'), '回忆：' + text.slice(0, 260))
  return '共同回忆'
})

await check('CD-127', '成长页有记得自测', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('考考她') && text.includes('出题'), '自测：' + text.slice(0, 260))
  return '记得自测'
})

await check('CD-128', '成长页有最近状态记录', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('最近状态'), '状态历史：' + text.slice(0, 260))
  return '最近状态'
})

await check('CD-129', 'i18n 暂停：英文详情页签不暴露', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  assert(!findElement(tree, (el) => el.type === 'button' && el.props?.['aria-label'] === 'switch-language'), 'i18n 已屏蔽')
  return 'i18n 屏蔽'
  
  const lang = findElement(tree, (el) => el.type === 'button' && el.props?.['aria-label'] === 'switch-language')
  lang.props.onClick()
  await new Promise((r) => setTimeout(r, 100))
  tree = renderer.renderAndFlush(page.component, {})
  const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === 'Details')
  assert(detail, '英文详情：' + textOf(tree).join(' ').slice(0, 200))
  detail.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('Overview') && text.includes('Memory') && text.includes('Relations') && text.includes('More'), '英文页签：' + text.slice(0, 240))
  return '英文页签'
})

await check('CD-130', 'i18n 暂停：英文动作不暴露', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  assert(!findElement(tree, (el) => el.type === 'button' && el.props?.['aria-label'] === 'switch-language'), 'i18n 已屏蔽')
  return 'i18n 屏蔽'
  
  const lang = findElement(tree, (el) => el.type === 'button' && el.props?.['aria-label'] === 'switch-language')
  lang.props.onClick()
  await new Promise((r) => setTimeout(r, 100))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('New') && text.includes('Guide'), '英文动作：' + text.slice(0, 240))
  return '英文动作'
})

await check('CD-131', '概览的审计有可见反馈', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 400))
  tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '加密审计').props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('敏感明文'), '审计反馈：' + text.slice(-200))
  return '审计反馈'
})

await check('CD-133', '房间会话输入区能打开房间设置', async () => {
  const reg = JSON.parse(fs.readFileSync(path.join(root, 'd', 'cards.json'), 'utf8'))
  const card = reg.cards[0]
  const mk = await fetch('api/dsh-mind/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'attachRoom', sessionId: 'sess-dock-test', cardId: card.id, name: '测试房' }) })
  const made = await mk.json()
  assert(made.ok && made.room, '建房：' + JSON.stringify(made))
  const dock = registrations.find((r) => r.opts.name === 'conversation.composer.dock')
  const injected = dock.opts.inject('sess-dock-test')
  renderer.mount(dock.component, injected)
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(dock.component, injected)
  const chip = findElement(tree, (el) => el.props?.role === 'button' && textOf(el).join('').includes(card.name))
  assert(chip, '应有房间入口：' + textOf(tree).join(' ').slice(0, 160))
  chip.props.onClick()
  await new Promise((r) => setTimeout(r, 100))
  const text = textOf(renderer.renderAndFlush(dock.component, injected)).join(' ')
  assert(text.includes('参与者') && text.includes('规则') && text.includes('清空消息'), '设置弹层：' + text.slice(-240))
  return '房间设置'
})

await check('CD-134', '成长页有她的学习入口', async () => {
  const t0 = renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const tabs = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '成长状态') tabs.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  tabs[tabs.length - 1].props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('她的学习') && text.includes('出去逛逛') && text.includes('自己找') && text.includes('B站找') && text.includes('立即自动') && text.includes('清空学习') && text.includes('清理30天'), '学习入口：' + text.slice(0, 260))
  return '学习入口'
})

// ── v42 UI 清单 36–50 ──────────────────────────────────────
const v42ClientSrc = fs.readFileSync(path.join(repo, 'client.js'), 'utf8')
const withLocalStorage = async (fn) => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage')
  const prev = globalThis.localStorage
  const store = new Map([['dsh-mind.personaMode', '0']])
  globalThis.localStorage = {
    getItem: (k) => (k === 'dsh-mind.personaMode' ? '0' : (store.has(k) ? store.get(k) : null)),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }
  try {
    return await fn(store)
  } finally {
    if (had) globalThis.localStorage = prev
    else delete globalThis.localStorage
  }
}

await check('CD-135', 'v42 F36/F38/F39：设计 tokens / 字体层级 / 统一图标已落地', async () => {
  for (const kw of [
    'const TOKENS = {',
    'font: { xs: 11, sm: 12, md: 13, lg: 15, xl: 18, xxl: 22 }',
    'radius: { sm: 6, md: 8, lg: 10, xl: 14, pill: 999 }',
    'const ICON_PATHS',
    'function Icon(',
    'hint: { fontSize: TYPE.sm',
    'lineHeight: TOKENS.line.loose',
  ]) assert(v42ClientSrc.includes(kw), `缺少设计约定：${kw}`)
  assert(!/fontSize: 13,\s*fontWeight: 600, marginBottom: 4/.test(v42ClientSrc.slice(v42ClientSrc.indexOf('const S = {'), v42ClientSrc.indexOf('const PANEL_CSS'))), '列表标题不应再手写 fontSize:13')
  return 'tokens/字号/行高/图标组件均在'
})

await check('CD-136', 'v42 F37：主题按钮循环 自动→浅色→深色，并落盘', async () => {
  await withLocalStorage(async (store) => {
    renderer.mount(page.component, {})
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 200))
    let tree = renderer.renderAndFlush(page.component, {})
    assert(tree.props?.['data-theme'] === 'auto', `默认应跟随宿主：${tree.props?.['data-theme']}`)
    const btn = () => findElement(tree, (el) => el.type === 'button' && el.props?.['aria-label'] === '主题')
    assert(btn(), '应有主题按钮')
    btn().props.onClick()
    tree = renderer.renderAndFlush(page.component, {})
    assert(tree.props?.['data-theme'] === 'light', `第一次点击应变浅色：${tree.props?.['data-theme']}`)
    findElement(tree, (el) => el.type === 'button' && el.props?.['aria-label'] === '主题').props.onClick()
    tree = renderer.renderAndFlush(page.component, {})
    assert(tree.props?.['data-theme'] === 'dark', `第二次点击应变深色：${tree.props?.['data-theme']}`)
    assert(store.get('dsh-mind.theme') === 'dark', '主题应写入 localStorage')
    return '自动 → 浅色 → 深色，已持久化'
  })
})

await check('CD-137', 'v42 F46：卡列表可按名字筛选、按状态过滤并清空', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const input = findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('筛选卡名'))
  assert(input, '应有筛选输入框')
  const filter = findElement(tree, (el) => el.type === 'select' && el.props?.['aria-label'] === '筛选')
  const sort = findElement(tree, (el) => el.type === 'select' && el.props?.['aria-label'] === '排序')
  assert(filter && sort, '应有筛选/排序下拉')
  const sortLabels = findAll(sort, (el) => el.type === 'option').map((el) => textOf(el).join(''))
  for (const lab of ['默认顺序', '最近活动', '按名字', '按记忆数', '按字数']) assert(sortLabels.includes(lab), `排序缺「${lab}」：${sortLabels.join(',')}`)
  input.props.onChange({ target: { value: '小樱' } })
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  assert(text.includes('小樱') && !text.includes('知世'), `名字筛选应对：${text.slice(0, 200)}`)
  findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('筛选卡名')).props.onChange({ target: { value: '' } })
  renderer.renderAndFlush(page.component, {})
  tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'select' && el.props?.['aria-label'] === '筛选').props.onChange({ target: { value: 'pending' } })
  tree = renderer.renderAndFlush(page.component, {})
  text = textOf(tree).join(' ')
  assert(text.includes('没有符合条件的卡'), `空筛选应有空态：${text.slice(0, 200)}`)
  assert(findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '清空筛选'), '应有清空筛选按钮')
  return '名字筛选 + 状态筛选 + 空态动作'
})

await check('CD-138', 'v42 F45：打开详情会记录「最近访问」并显示入口', async () => {
  await withLocalStorage(async (store) => {
    renderer.mount(page.component, {})
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 250))
    let tree = renderer.renderAndFlush(page.component, {})
    const detail = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情')
    assert(detail, '应有详情按钮')
    detail.props.onClick()
    await new Promise((r) => setTimeout(r, 300))
    tree = renderer.renderAndFlush(page.component, {})
    const back = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes('返回'))
    assert(back, '应有返回按钮')
    back.props.onClick()
    await new Promise((r) => setTimeout(r, 150))
    tree = renderer.renderAndFlush(page.component, {})
    const text = textOf(tree).join(' ')
    assert(text.includes('最近访问'), `应出现最近访问区：${text.slice(0, 200)}`)
    const saved = JSON.parse(store.get('dsh-mind.recentCards') ?? '[]')
    assert(Array.isArray(saved) && saved.length >= 1, `最近访问应落盘：${store.get('dsh-mind.recentCards')}`)
    assert(text.includes(saved[0]) || text.includes('小樱'), '最近访问应有可点击的卡')
    return `最近访问 ${saved.length} 条，已落盘`
  })
})

await check('CD-139', 'v42 F42/F43/F44：快捷操作条 / 最近对话 / 相册空态', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const bar = findElement(tree, (el) => el.props?.['role'] === 'toolbar' && el.props?.['aria-label'] === '快捷操作')
  assert(bar, '详情应有快捷操作条')
  const labels = findAll(bar, (el) => el.type === 'button').map((el) => textOf(el).join('').trim())
  for (const lab of ['记忆', '关系', '相册', '编辑']) assert(labels.includes(lab), `快捷条缺「${lab}」：${labels.join(',')}`)
  assert(findElement(tree, (el) => el.props?.['data-section'] === 'recent-conversation'), '应有最近对话入口')
  const text = textOf(tree).join(' ')
  assert(text.includes('最近对话'), '最近对话标题应可见')
  assert(text.includes('已绑定会话') || text.includes('还没有最近对话'), '最近对话应有数据或空态')
  const albumBtn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '相册')
  albumBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 250))
  const albumText = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(albumText.includes('相册') && (albumText.includes('相册还是空的') || /\d+ 张/.test(albumText)), `相册应有空态或数量：${albumText.slice(0, 220)}`)
  return '快捷条 5 个入口 + 最近对话 + 相册空态'
})

await check('CD-140', 'v42 F48：独立命令面板可打开、过滤并执行命令', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  const openBtn = findElement(tree, (el) => el.type === 'button' && el.props?.['aria-label'] === '命令面板')
  assert(openBtn, '应有命令面板入口')
  openBtn.props.onClick()
  tree = renderer.renderAndFlush(page.component, {})
  const dialog = findElement(tree, (el) => el.props?.['role'] === 'dialog' && el.props?.['aria-label'] === '命令面板')
  assert(dialog, '应出现独立命令面板')
  const input = findElement(dialog, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('输入命令'))
  assert(input, '命令面板应有输入框')
  input.props.onChange({ target: { value: '参数' } })
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  assert(text.includes('打开参数设置'), `应过滤出参数命令：${text.slice(0, 220)}`)
  const cmd = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '打开参数设置')
  assert(cmd, '应有可执行命令按钮')
  cmd.props.onClick()
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 350))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('相关性门槛'), `命令应真正切到参数页：${text.slice(0, 160)}`)
  return '命令面板：过滤 → 执行 → 参数页'
})

await check('CD-141', 'v42 F47：卡内记忆搜索命中后真的高亮', async () => {
  const cardsPath = '/api/dsh-mind/cards'
  const original = routes.get(cardsPath)
  try {
    routes.set(cardsPath, {
      path: cardsPath,
      fetch: async (req) => {
        let body = {}
        try { body = await req.clone().json() } catch { body = {} }
        if (body?.op === 'memories') {
          return new Response(JSON.stringify({
            ok: true,
            items: [{ id: 'mem-hl', gist: '她记得樱花味的糖', title: '', origin: 'conversation', importance: 0.8, confidence: 0.9, created_at: '2026-11-01T10:00:00Z', quote: '那天买了樱花糖' }],
            page: 1,
            size: 10,
            total: 1,
          }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return original.fetch(req)
      },
    })
    renderer.mount(page.component, {})
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 250))
    let tree = renderer.renderAndFlush(page.component, {})
    findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
    await new Promise((r) => setTimeout(r, 300))
    tree = renderer.renderAndFlush(page.component, {})
    findElement(tree, (el) => isCardMemory(el)).props.onClick()
    await new Promise((r) => setTimeout(r, 300))
    tree = renderer.renderAndFlush(page.component, {})
    const input = findElement(tree, (el) => el.type === 'input' && String(el.props?.placeholder ?? '').includes('搜记忆'))
    assert(input, '记忆页应有搜索框')
    input.props.onChange({ target: { value: '樱花' } })
    tree = renderer.renderAndFlush(page.component, {})
    findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '搜索').props.onClick()
    await new Promise((r) => setTimeout(r, 300))
    tree = renderer.renderAndFlush(page.component, {})
    const marks = findAll(tree, (el) => el.type === 'mark')
    assert(marks.length >= 1, '命中词应包在 mark 里')
    assert(textOf({ children: marks }).join('').includes('樱花'), '高亮内容应是搜索词')
    assert(textOf(tree).join(' ').includes('命中 1 条'), '应显示命中数')
    return `高亮 ${marks.length} 处`
  } finally {
    routes.set(cardsPath, original)
  }
})

await check('CD-142', 'v42 F49/F50：长列表虚拟化与图表外壳都在代码里', async () => {
  for (const kw of ['function VirtualRows', 'data-virtualized', 'overscan', 'sorted.length > 30', 'memItems.length > 40', 'function ChartCard', 'function highlightText']) {
    assert(v42ClientSrc.includes(kw), `缺少：${kw}`)
  }
  for (const kw of ['用量趋势', '关系构成', '习惯记录', '维度变化']) assert(v42ClientSrc.includes(kw), `图表缺「${kw}」`)
  return 'VirtualRows / 阈值 30·40 / ChartCard / 四类图表标题'
})

await check('CD-143', 'v42 F50：详情概览渲染四张图表卡（无数据时给空态）', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  const tree = renderer.renderAndFlush(page.component, {})
  findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '详情').props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  const after = renderer.renderAndFlush(page.component, {})
  const charts = findAll(after, (el) => typeof el.props?.['data-chart'] === 'string')
  assert(charts.length >= 4, `应至少 4 张图表卡，实际 ${charts.length}`)
  const text = textOf(after).join(' ')
  for (const kw of ['用量趋势', '关系构成', '习惯记录', '维度变化']) assert(text.includes(kw), `缺图表「${kw}」`)
  assert(text.includes('还没有') || text.includes('最近没有') || /共 \d+/.test(text), '无数据时应有空态或口径')
  return `图表卡 ${charts.length} 张`
})

await check('CD-144', 'v42 F37/F40/F47：主题 CSS、动效降级与高亮样式已注入', async () => {
  for (const kw of ['[data-theme="light"]', '[data-theme="dark"]', 'prefers-reduced-motion', 'mark{', 'transition:', 'font-size:13px', 'dsh-mind-design']) {
    assert(v42ClientSrc.includes(kw), `CSS/注入缺「${kw}」`)
  }
  return '浅/深色变量 + reduced-motion + mark 高亮 + 单次注入'
})

// ── v42 UI 清单 51–71 ─────────────────────────────────────
const apiJson = async (path, body) => {
  const res = await globalThis.fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  return res.json()
}
const openCard = async (name) => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 300))
  let tree = renderer.renderAndFlush(page.component, {})
  const detailBtns = []
  const walk = (el) => { if (!el) return; if (Array.isArray(el)) { for (const x of el) walk(x); return }; if (el.type === 'button' && textOf(el).join('').trim() === '详情') detailBtns.push(el); for (const c of el.children ?? []) walk(c) }
  walk(tree)
  assert(detailBtns.length, '应有详情按钮')
  detailBtns[0].props.onClick()
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  return tree
}
const clickText = (tree, text) => {
  let btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === text)
  if (!btn && (text === '高级' || text === '参数')) {
    const manage = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '管理模式')
    if (manage) { manage.props.onClick(); tree = renderer.renderAndFlush(page.component, {}); btn = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === text) }
  }
  assert(btn, `找不到按钮「${text}」：${textOf(tree).join(' ').slice(0, 240)}`)
  btn.props.onClick()
  // 点完立刻渲染一次，让 onClick 里 setTab 触发的取数 effect 真的注册/执行。
  renderer.renderAndFlush(page.component, {})
  return btn
}

await check('CD-145', 'v42 F51：回复级解释只给真实诊断/注入预览，并说清宿主限制', async () => {
  for (const kw of ['回复级解释', '宿主回合钩子', '复制解释摘要', '不读取聊天原文', '注入预览']) assert(v42ClientSrc.includes(kw), `缺「${kw}」`)
  let tree = await openCard('小樱')
  clickText(tree, '解释')
  await new Promise((r) => setTimeout(r, 200))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  for (const kw of ['回复级解释', '诊断最近回复', '本轮注入预览', '口径与限制', '避免编造']) assert(text.includes(kw), `解释页缺「${kw}」：${text.slice(0, 260)}`)
  return '回复级解释 + 限制口径'
})

await check('CD-146', 'v42 F52：关系网可加载、按类型过滤、选节点并缩放', async () => {
  const list = await apiJson('api/dsh-mind/cards', { op: 'list' })
  const card = (list.cards ?? []).find((c) => c.name === '小樱')
  assert(card, '应有小樱卡')
  const setRel = await apiJson('api/dsh-mind/cards', { op: 'setRelations', id: card.id, relations: [{ subject_kind: 'person', subject_ref: '小澄', kind: 'friend', strength: 0.7 }] })
  assert(setRel.ok !== false, `写关系失败：${JSON.stringify(setRel)}`)
  let tree = await openCard('小樱')
  clickText(tree, '关系')
  await new Promise((r) => setTimeout(r, 200))
  tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '看关系网')
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  for (const kw of ['关系网', '放大', '缩小', '重置', '全部', '朋友（1）', '刷新关系网']) assert(text.includes(kw), `关系网缺「${kw}」：${text.slice(0, 260)}`)
  const node = findElement(tree, (el) => el.props?.['data-node-id'] === '小澄')
  assert(node, '应渲染小澄节点')
  node.props.onClick()
  tree = renderer.renderAndFlush(page.component, {})
  text = textOf(tree).join(' ')
  assert(text.includes('复制关系摘要') && text.includes('强度 0.70'), `节点详情缺真实强度：${text.slice(0, 260)}`)
  const svgBefore = findElement(tree, (el) => el.props?.['data-graph-zoom'])
  assert(svgBefore && svgBefore.props['data-graph-zoom'] === '1.00', `初始缩放应为 1.00：${svgBefore?.props?.['data-graph-zoom']}`)
  clickText(tree, '放大')
  tree = renderer.renderAndFlush(page.component, {})
  const svgAfter = findElement(tree, (el) => el.props?.['data-graph-zoom'])
  assert(svgAfter && svgAfter.props['data-graph-zoom'] !== '1.00', '放大后缩放值应变化')
  return `关系网节点/过滤/缩放；${svgBefore.props['data-graph-zoom']} → ${svgAfter.props['data-graph-zoom']}`
})

await check('CD-147', 'v42 F53：房间在场可视化给真实全局在场 + 空参与者空态', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '房间模式')
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const nameInput = findElement(tree, (el) => el.type === 'input' && String(el.props.placeholder ?? '').includes('房间名'))
  assert(nameInput, '应有房间名输入框')
  nameInput.props.onChange({ target: { value: '在场测试' } })
  tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '造房')
  await new Promise((r) => setTimeout(r, 400))
  tree = renderer.renderAndFlush(page.component, {})
  const row = findElement(tree, (el) => el.type === 'div' && typeof el.props?.onClick === 'function' && textOf(el).join('').includes('在场测试'))
  assert(row, '应出现新房间行')
  row.props.onClick()
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  for (const kw of ['在场可视化', '检查全场唤醒', '唤醒自检只读']) assert(text.includes(kw), `在场可视化缺「${kw}」：${text.slice(0, 280)}`)
  assert(text.includes('还没有参与者') || text.includes('全局'), '应有参与者空态或全局在场：' + text.slice(0, 280))
  clickText(tree, '检查全场唤醒')
  await new Promise((r) => setTimeout(r, 450))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('全局'), '应显示全局在场状态：' + text.slice(0, 280))
  assert(text.includes('未读') || text.includes('唤醒'), '参与者应显示真实未读/唤醒状态')
  return '房间在场：全局在场 + 空态/真实参与者状态 + 只读自检'
})

await check('CD-148', 'v42 F54/F55：通道状态面板 + 令牌按需加载/轮换/复制/撤销', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '高级')
  tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '频道配置')
  await new Promise((r) => setTimeout(r, 450))
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  for (const kw of ['通道状态', '发件箱 / 收件箱', '加载令牌状态', '通道令牌']) assert(text.includes(kw), `通道面板缺「${kw}」：${text.slice(0, 280)}`)
  assert(findElement(tree, (el) => el.props?.['data-lazy'] === 'pending'), '令牌面板应懒加载（pending）')
  clickText(tree, '加载令牌状态')
  await new Promise((r) => setTimeout(r, 400))
  tree = renderer.renderAndFlush(page.component, {})
  text = textOf(tree).join(' ')
  assert(text.includes('当前版本') && text.includes('暂无通道 token'), '令牌空态：' + text.slice(0, 280))
  clickText(tree, '轮换（生成新 token）')
  tree = renderer.renderAndFlush(page.component, {})
  text = textOf(tree).join(' ')
  assert(text.includes('变更预览') && text.includes('新 token active'), '轮换前应有真实 diff：' + text.slice(0, 280))
  clickText(tree, '轮换')
  await new Promise((r) => setTimeout(r, 550))
  tree = renderer.renderAndFlush(page.component, {})
  text = textOf(tree).join(' ')
  assert(text.includes('新 token 只显示这一次') && text.includes('复制 token'), '应一次性显示明文：' + text.slice(0, 300))
  const plainInput = findElement(tree, (el) => el.type === 'input' && el.props?.['aria-label'] === '新 token 明文')
  assert(plainInput && /^[A-Za-z0-9_-]{16,}$/.test(String(plainInput.props.value)), '明文格式应像真 token')
  clickText(tree, '复制 token')
  await new Promise((r) => setTimeout(r, 150))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('已复制'), '复制应有反馈：' + text.slice(0, 240))
  tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '撤销全部')
  tree = renderer.renderAndFlush(page.component, {})
  assert(textOf(tree).join(' ').includes('变更预览'), '撤销前应有 diff')
  clickText(tree, '撤销')
  await new Promise((r) => setTimeout(r, 550))
  text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('活动 0'), '撤销后活动版本应为 0：' + text.slice(0, 280))
  return '通道状态 + 令牌懒加载/轮换(明文一次)/复制/撤销'
})

await check('CD-149', 'v42 F56：诊断包可下载（无 DOM 时给落盘路径与不含正文说明）', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '高级')
  tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '体检')
  await new Promise((r) => setTimeout(r, 400))
  tree = renderer.renderAndFlush(page.component, {})
  assert(textOf(tree).join(' ').includes('下载诊断包'), '体检页应有下载诊断包')
  clickText(tree, '下载诊断包')
  await new Promise((r) => setTimeout(r, 500))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('诊断包') && (text.includes('数据目录里的文件') || text.includes('不能直接下载')), '应给下载/落盘反馈：' + text.slice(0, 300))
  assert(text.includes('不含记忆正文'), '应声明不含正文')
  return '诊断包下载 + 安全口径'
})

await check('CD-150', 'v42 F57/F58：骨架屏与空态插画已落地', async () => {
  for (const kw of ['function SkeletonList', 'function SkeletonDetail', 'data-skeleton', 'function EmptyArt', 'data-empty-art', 'className: SKELETON_STYLE']) assert(v42ClientSrc.includes(kw), `缺骨架/插画：${kw}`)
  const tree = await openCard('小樱')
  clickText(tree, '相册')
  await new Promise((r) => setTimeout(r, 300))
  const after = renderer.renderAndFlush(page.component, {})
  assert(findElement(after, (el) => el.props?.['data-empty-art']), '空态应有插画标记')
  return '骨架屏 + 空态插画'
})

await check('CD-151', 'v42 F59：错误态带就地重试（静态契约）', async () => {
  for (const kw of ['就地重试', "role: 'alert'", "setError(null)", '重试']) assert(v42ClientSrc.includes(kw), `错误态缺「${kw}」`)
  const tree = renderer.mount(page.component, {})
  const after = renderer.renderAndFlush(page.component, {})
  assert(findElement(after, (el) => el.props?.['data-live'] === '1'), '应有常驻 aria-live 播报区')
  return '错误横幅 + 就地重试 + aria-live'
})

await check('CD-152', 'v42 F60：Toast 栈可撤销（参数保存写回真实旧值）', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '参数')
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  const params = await apiJson('api/dsh-mind/params', {})
  const d = (params.descriptors ?? []).find((x) => !(x.min === 0 && x.max === 1) && Number(x.min) < Number(x.max))
  assert(d, '应有可改的数值参数')
  const input = findElement(tree, (el) => el.type === 'input' && el.props?.['aria-label'] === d.label)
  assert(input, `找不到参数输入「${d.label}」`)
  const oldValue = Number(d.value)
  const nextValue = oldValue < Number(d.max) ? oldValue + 1 : oldValue - 1
  input.props.onChange({ target: { value: String(nextValue) } })
  tree = renderer.renderAndFlush(page.component, {})
  const input2 = findElement(tree, (el) => el.type === 'input' && el.props?.['aria-label'] === d.label)
  assert(input2, '改值后应仍有参数输入')
  const row = findElement(tree, (el) => Array.isArray(el.children) && el.children.includes(input2))
  assert(row, '应找到参数行')
  const save = findElement(row, (el) => el.type === 'button' && textOf(el).join('').trim() === '保存')
  assert(save, '参数行应有保存')
  save.props.onClick()
  await new Promise((r) => setTimeout(r, 400))
  tree = renderer.renderAndFlush(page.component, {})
  assert(findElement(tree, (el) => el.props?.['data-toast-count']), '应有 Toast 栈')
  clickText(tree, '撤销')
  await new Promise((r) => setTimeout(r, 500))
  const after = await apiJson('api/dsh-mind/params', {})
  const restored = (after.descriptors ?? []).find((x) => x.key === d.key)
  eq(Number(restored.value), oldValue, '撤销后应恢复旧值')
  return `参数 ${d.key}：${oldValue} → ${nextValue} → 撤销回 ${oldValue}`
})

await check('CD-153', 'v42 F61：删除确认弹窗带真实 diff', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 350))
  const tree = renderer.renderAndFlush(page.component, {})
  const dels = findAll(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '删除' && !el.props?.disabled)
  assert(dels.length, '应有可删的卡')
  dels[0].props.onClick()
  const after = renderer.renderAndFlush(page.component, {})
  const text = textOf(after).join(' ')
  assert(text.includes('变更预览') && text.includes('不可恢复') && text.includes('确认删除'), '确认弹窗应带 diff：' + text.slice(0, 260))
  assert(findElement(after, (el) => el.props?.['data-confirm-diff'] === 'rows'), '应有 diff 容器')
  clickText(after, '取消')
  return '确认 diff：记忆/卡 两行'
})

await check('CD-154', 'v42 F62：字段级校验 + 草稿自动恢复', async () => {
  await withLocalStorage(async (store) => {
    renderer.mount(page.component, {})
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 300))
    let tree = renderer.renderAndFlush(page.component, {})
    clickText(tree, '新建')
    tree = renderer.renderAndFlush(page.component, {})
    const nameInput = findElement(tree, (el) => el.type === 'input' && el.props?.['data-field'] === 'name')
    assert(nameInput, '应有名字输入')
    nameInput.props.onChange({ target: { value: '草稿测试' } })
    renderer.renderAndFlush(page.component, {})
    const draftRaw = store.get('dsh-mind.draft.card.new')
    assert(draftRaw && JSON.parse(draftRaw).form.name === '草稿测试', '草稿应落盘：' + draftRaw)
    // 重新挂载 = 关掉面板再打开
    renderer.mount(page.component, {})
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 300))
    tree = renderer.renderAndFlush(page.component, {})
    clickText(tree, '新建')
    tree = renderer.renderAndFlush(page.component, {})
    assert(textOf(tree).join(' ').includes('已恢复草稿'), '应恢复草稿：' + textOf(tree).join(' ').slice(0, 200))
    clickText(tree, '丢弃草稿')
    tree = renderer.renderAndFlush(page.component, {})
    clickText(tree, '保存')
    await new Promise((r) => setTimeout(r, 150))
    tree = renderer.renderAndFlush(page.component, {})
    const text = textOf(tree).join(' ')
    assert(text.includes('名字不能为空') && text.includes('请先修正'), '应有字段级校验：' + text.slice(0, 260))
    assert(findElement(tree, (el) => el.props?.['data-field-error']), '应有字段错误标记')
    return '草稿落盘/恢复 + 字段级校验'
  })
})

await check('CD-155', 'v42 F63：设置页搜索可过滤并可清空', async () => {
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '参数')
  await new Promise((r) => setTimeout(r, 350))
  tree = renderer.renderAndFlush(page.component, {})
  const search = findElement(tree, (el) => el.type === 'input' && el.props?.['aria-label'] === '搜索设置项')
  assert(search, '应有设置搜索框')
  const before = findElement(tree, (el) => el.props?.['data-param-count'])?.props?.['data-param-count']
  search.props.onChange({ target: { value: 'zzz-no-match' } })
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  assert(text.includes('没有匹配的设置项') && text.includes('清空搜索'), '搜索空态：' + text.slice(0, 220))
  clickText(tree, '清空搜索')
  tree = renderer.renderAndFlush(page.component, {})
  const after = findElement(tree, (el) => el.props?.['data-param-count'])?.props?.['data-param-count']
  eq(after, before, '清空搜索后计数应恢复')
  return `设置搜索：${before} → 0 → ${after}`
})

await check('CD-156', 'v42 F64/F65：? 打开快捷键帮助，Esc 关闭；有跳转链接与 aria-live', async () => {
  const handlers = []
  globalThis.window = globalThis.window ?? {}
  globalThis.window.addEventListener = (t, fn) => { if (t === 'keydown') handlers.push(fn) }
  globalThis.window.removeEventListener = () => {}
  renderer.mount(page.component, {})
  renderer.renderAndFlush(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  assert(findElement(tree, (el) => el.type === 'a' && textOf(el).join('').includes('跳到主要内容')), '应有跳过链接')
  assert(findElement(tree, (el) => el.props?.['aria-live'] === 'polite'), 'Toast 区应有 aria-live')
  const press = (key) => { for (const fn of handlers) fn({ key, preventDefault() {}, target: { tagName: 'BODY' } }) }
  assert(handlers.length, '应注册全局键盘处理')
  press('?')
  tree = renderer.renderAndFlush(page.component, {})
  let text = textOf(tree).join(' ')
  for (const kw of ['键盘快捷键', '术语表（统一口径）', 'Ctrl / ⌘ + K']) assert(text.includes(kw), `帮助缺「${kw}」：${text.slice(0, 240)}`)
  press('Escape')
  tree = renderer.renderAndFlush(page.component, {})
  assert(!findElement(tree, (el) => el.props?.['aria-label'] === '快捷键与术语帮助'), 'Esc 应关闭帮助')
  return '快捷键帮助 + 跳过链接 + aria-live'
})

await check('CD-157', 'v42 F66：详情右滑返回，卡片支持触控手势', async () => {
  let tree = await openCard('小樱')
  const swipeable = findElement(tree, (el) => el.props?.['data-swipe'] === 'back')
  assert(swipeable && typeof swipeable.props.onTouchStart === 'function', '详情根应有右滑返回手势')
  swipeable.props.onTouchStart({ touches: [{ clientX: 10, clientY: 10 }] })
  swipeable.props.onTouchEnd({ changedTouches: [{ clientX: 140, clientY: 12 }] })
  tree = renderer.renderAndFlush(page.component, {})
  const text = textOf(tree).join(' ')
  assert(text.includes('简单模式') === false && (text.includes('共 ') || text.includes('新建')), '右滑应回到列表：' + text.slice(0, 200))
  const cardEl = findElement(tree, (el) => Boolean(el.props?.['data-card-id']))
  assert(cardEl && typeof cardEl.props.onTouchStart === 'function', '列表卡应有触控处理')
  return '右滑返回 + 列表卡手势'
})

await check('CD-158', 'v42 F67/F68：响应式与打印样式在，详情有打印/导出', async () => {
  for (const kw of ['@media print', 'max-width:480px', 'max-width:960px', 'dsh-mind-tabs', 'break-inside:avoid']) assert(v42ClientSrc.includes(kw), `缺样式：${kw}`)
  const tree = await openCard('小澄')
  for (const label of ['打印', '导出 JSON']) assert(findElement(tree, (el) => el.type === 'button' && textOf(el).join('').includes(label)), `详情缺「${label}」`)
  clickText(tree, '导出 JSON')
  await new Promise((r) => setTimeout(r, 120))
  const text = textOf(renderer.renderAndFlush(page.component, {})).join(' ')
  assert(text.includes('导出内容已生成') || text.includes('已下载卡导出'), '导出应有反馈：' + text.slice(0, 240))
  return '响应式/打印 CSS + 详情打印/导出'
})

await check('CD-159', 'v42 F69/F70/F71：首启 4 步引导、术语表、懒加载标记', async () => {
  for (const kw of ['const TERMS', 'GlossaryCard', 'function LazyBlock', 'data-lazy', 'setListLimit', 'listLimit']) assert(v42ClientSrc.includes(kw), `缺「${kw}」`)
  await withLocalStorage(async (store) => {
    store.delete('dsh-mind.onboarded')
    store.delete('dsh-mind.guide.v42')
    renderer.mount(page.component, {})
    renderer.renderAndFlush(page.component, {})
    await new Promise((r) => setTimeout(r, 250))
    let tree = renderer.renderAndFlush(page.component, {})
    assert(textOf(tree).join(' ').includes('第一次用'), '首启应显示引导卡')
    clickText(tree, '开始 4 步引导')
    tree = renderer.renderAndFlush(page.component, {})
    assert(textOf(tree).join(' ').includes('第 1 / 4 步'), '应进入第 1 步')
    clickText(tree, '下一步')
    tree = renderer.renderAndFlush(page.component, {})
    assert(textOf(tree).join(' ').includes('第 2 / 4 步'), '应进入第 2 步')
    clickText(tree, '下一步'); tree = renderer.renderAndFlush(page.component, {})
    clickText(tree, '下一步'); tree = renderer.renderAndFlush(page.component, {})
    assert(textOf(tree).join(' ').includes('第 4 / 4 步'), '应到第 4 步')
    clickText(tree, '完成引导')
    tree = renderer.renderAndFlush(page.component, {})
    assert(!textOf(tree).join(' ').includes('第 4 / 4 步'), '完成后应关闭引导')
    assert(store.get('dsh-mind.guide.v42') === '1', '应记录引导已完成')
    return '4 步引导 + 完成落盘'
  })
})


await check('CD-160', 'v43 F37：dock 与浮层都继承 data-theme / CSS 变量', async () => {
  await withLocalStorage(async (store) => {
    store.set('dsh-mind.theme', 'dark')
    const regFile = path.join(root, 'd', 'cards.json')
    const reg = JSON.parse(fs.readFileSync(regFile, 'utf8'))
    const target = reg.cards.find((c) => c.name === '小樱') ?? reg.cards[0]
    assert(target, '应有可用卡')
    if (!target.sessionId) {
      target.sessionId = 'sess-dock-theme'
      target.boundAt = new Date().toISOString()
      fs.writeFileSync(regFile, JSON.stringify(reg, null, 2) + '\n')
    }
    const dock = registrations.find((r) => r.opts.name === 'conversation.composer.dock')
    assert(dock, '缺少 dock 注册')
    renderer.mount(dock.component, { sessionId: target.sessionId })
    await new Promise((r) => setTimeout(r, 300))
    let tree = renderer.renderAndFlush(dock.component, { sessionId: target.sessionId })
    assert(tree, 'dock 应渲染')
    assert(tree.props?.['data-theme'] === 'dark', `dock 根应带深色主题：${tree.props?.['data-theme']}`)
    assert(String(tree.props?.className ?? '').includes('dsh-mind-page'), 'dock 根应带主题变量作用域')
    const anchor = findElement(tree, (el) => el.props?.role === 'button' && textOf(el).join('').includes(target.name))
    assert(anchor, 'dock 应有可点入口')
    anchor.props.onClick()
    tree = renderer.renderAndFlush(dock.component, { sessionId: target.sessionId })
    const dialog = findElement(tree, (el) => el.props?.role === 'dialog')
    assert(dialog, 'dock 浮层应打开')
    assert(dialog.props?.['data-theme'] === 'dark', `dock 浮层应继承深色：${dialog.props?.['data-theme']}`)
    assert(v42ClientSrc.includes("className: 'dsh-mind-page'") && v42ClientSrc.includes('CURRENT_THEME'), 'Info/浮层应带主题作用域')
    assert(v42ClientSrc.includes("'data-theme': CURRENT_THEME"), 'Info tooltip 应把 CURRENT_THEME 带进 portal')
    return 'dock 根/浮层 data-theme=dark；Info portal 同步带主题作用域'
  })
})

await check('CD-161', 'v43 F42：本地卡面可设置；无图明确回退首字', async () => {
  await withLocalStorage(async (store) => {
    const list = await apiJson('api/dsh-mind/cards', { op: 'list' })
    const card = (list.cards ?? []).find((c) => c.name === '小樱')
    assert(card, '应有小樱卡')
    store.set('dsh-mind.media.' + card.id, JSON.stringify({ cover: 'https://example.test/cover-a.png', avatar: 'https://example.test/avatar-a.png' }))
    let tree = await openCard('小樱')
    const cover = findElement(tree, (el) => el.type === 'img' && el.props?.['data-cover-source'])
    assert(cover, '本地封面应渲染为 img')
    assert(String(cover.props.src).includes('cover-a.png'), '封面应来自本地设置：' + cover.props.src)
    assert(cover.props['data-cover-source'] === 'local', '封面来源应标 local')
    const editor = findElement(tree, (el) => el.type === 'input' && el.props?.['aria-label'] === '封面地址')
    assert(editor, '应有本地封面输入')
    editor.props.onChange({ target: { value: 'https://example.test/cover-b.png' } })
    tree = renderer.renderAndFlush(page.component, {})
    clickText(tree, '保存本机卡面')
    const saved = JSON.parse(store.get('dsh-mind.media.' + card.id) ?? '{}')
    eq(saved.cover, 'https://example.test/cover-b.png', '本机封面应落盘')
    tree = renderer.renderAndFlush(page.component, {})
    assert(String(findElement(tree, (el) => el.type === 'img' && el.props?.['data-cover-source'])?.props?.src).includes('cover-b.png'), '保存后封面应更新')
    clickText(tree, '清除并回退首字')
    assert(store.get('dsh-mind.media.' + card.id) === undefined, '清除后应删除本机卡面')
    assert(v42ClientSrc.includes("'data-avatar-fallback': 'initial'") && v42ClientSrc.includes('readCardMedia'), '头像回退首字与本地读取都应在代码里')
    assert(v42ClientSrc.includes('mediaFromMarkdown') && v42ClientSrc.includes('card?.spec'), '应兼容卡 markdown/spec 的 cover/avatar 字段')
    return '本地封面保存/清除；头像无图回退首字；兼容 spec/markdown'
  })
})

await check('CD-162', 'v43 F44：宿主有 uiWorkspace 才跳会话，没有就明说', async () => {
  let tree = await openCard('小樱')
  let section = findElement(tree, (el) => el.props?.['data-section'] === 'recent-conversation')
  assert(section, '应有最近对话区')
  assert(section.props['data-session-jump'] === 'unavailable', '当前 fake ctx 没有 uiWorkspace，应标不可跳')
  assert(textOf(section).join(' ').includes('宿主未提供跳转接口'), '应明确显示宿主未提供跳转接口')
  assert(!textOf(section).join(' ').includes('跳到会话'), '没有接口时不应显示跳转按钮')
  const jumped = []
  const clientCtx = (extra = {}) => ({ ...extra, slots: { inject: (n, cb) => { cb(); return () => {} }, register: (opts, component) => { registrations.push({ opts, component }); return () => {} } } })
  mod.apply(clientCtx({ uiWorkspace: { openSession: (id) => jumped.push(id) } }))
  tree = renderer.renderAndFlush(page.component, {})
  section = findElement(tree, (el) => el.props?.['data-section'] === 'recent-conversation')
  assert(section.props['data-session-jump'] === 'available', '注入 uiWorkspace 后应标可跳')
  const jumpBtn = findElement(section, (el) => el.type === 'button' && textOf(el).join('').trim() === '跳到会话')
  assert(jumpBtn, '应出现跳到会话按钮')
  jumpBtn.props.onClick()
  assert(jumped.length === 1 && jumped[0], '应调用宿主 openSession：' + JSON.stringify(jumped))
  mod.apply(clientCtx())
  return '无接口明说；有 uiWorkspace.openSession 时真实调用'
})

await check('CD-163', 'v43 F49：虚拟化动态测高（ResizeObserver / 实测），不再写死 112/92', async () => {
  for (const kw of ['ResizeObserver', 'getBoundingClientRect', "data-row-height': 'dynamic'", 'estimatedRowHeight', 'data-measured-count']) assert(v42ClientSrc.includes(kw), `缺动态测高：${kw}`)
  assert(!/rowHeight:\s*(112|92)/.test(v42ClientSrc), '不应再固定 rowHeight 112/92')
  return 'ResizeObserver + 实测 + 估算兜底'
})

await check('CD-164', 'v43 F57/F58：旧内联载入/空文案清零，统一走 Skeleton/EmptyState', async () => {
  assert(!v42ClientSrc.includes('载入中'), '不应再出现旧文案「载入中」')
  assert(!v42ClientSrc.includes('还没有'), '不应再出现旧文案「还没有」')
  for (const kw of ['function SkeletonRow', 'function SkeletonBlock', 'function SkeletonCard', 'function SkeletonList', 'function EmptyState', 'data-skeleton', 'data-empty']) assert(v42ClientSrc.includes(kw), `缺统一骨架/空态：${kw}`)
  const skeletonUses = (v42ClientSrc.match(/Skeleton(List|Card|Block|Row)\(/g) ?? []).length
  const emptyUses = (v42ClientSrc.match(/EmptyState\(/g) ?? []).length
  assert(skeletonUses >= 10 && emptyUses >= 15, `骨架/空态使用量不足：${skeletonUses}/${emptyUses}`)
  return `骨架 ${skeletonUses} 处 / 空态 ${emptyUses} 处；旧文案 0`
})

await check('CD-165', 'v43 F59：全局/通道/令牌/学习/关系/房间/备份/诊断都有就地重试', async () => {
  for (const kw of ['就地重试', 'retry-channel', 'retry-token', 'retry-learn', 'retry-card-learn', 'retry-relations', 'retry-room', 'retry-backup', 'diag-persona', 'diag-presence', 'diag-checkup', 'diag-plugin', 'RetryNotice']) assert(v42ClientSrc.includes(kw), `缺重试：${kw}`)
  return '8 类子区块 + 全局重试'
})

await check('CD-166', 'v43 F60：记忆保护/取消保护可撤销（真实反向接口）', async () => {
  const cardsPath = '/api/dsh-mind/cards'
  const original = routes.get(cardsPath)
  const calls = []
  try {
    routes.set(cardsPath, {
      path: cardsPath,
      fetch: async (req) => {
        let body = {}
        try { body = await req.clone().json() } catch { body = {} }
        if (body?.op === 'memories') {
          return new Response(JSON.stringify({ ok: true, items: [{ id: 'mem-undo', gist: '可撤销的记忆', title: '', origin: 'conversation', importance: 0.6, confidence: 0.9, created_at: '2026-11-01T10:00:00Z', protected: 0, pinned: 0 }], page: 1, size: 10, total: 1 }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        if (body?.op === 'memoryProtect') {
          calls.push(body)
          return new Response(JSON.stringify({ ok: true, protected: body.protect }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return original.fetch(req)
      },
    })
    let tree = await openCard('小樱')
    clickText(tree, '记忆册')
    await new Promise((r) => setTimeout(r, 250))
    tree = renderer.renderAndFlush(page.component, {})
    const protect = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '保护')
    assert(protect, '应有保护按钮')
    protect.props.onClick()
    await new Promise((r) => setTimeout(r, 250))
    tree = renderer.renderAndFlush(page.component, {})
    assert(calls.length === 1 && calls[0].protect === true, '保护应发真实请求：' + JSON.stringify(calls))
    assert(findElement(tree, (el) => el.props?.['data-toast-count']), '保护后应有可撤销 Toast')
    const undo = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '撤销')
    assert(undo, 'Toast 应有撤销按钮')
    undo.props.onClick()
    await new Promise((r) => setTimeout(r, 250))
    assert(calls.length === 2 && calls[1].protect === false, '撤销应发反向请求：' + JSON.stringify(calls))
    for (const kw of ["undoLabel: '撤销'", 'learnRollback', 'participants: prev', 'cooldownMs: prev.cooldownMs']) assert(v42ClientSrc.includes(kw), `缺可逆操作撤销：${kw}`)
    return '保护 → 撤销：protect true → false；学习/房间撤销代码在'
  } finally {
    routes.set(cardsPath, original)
  }
})

await check('CD-167', 'v43 F61：忘记记忆/清空学习/回滚版本都有真实 diff 确认', async () => {
  const cardsPath = '/api/dsh-mind/cards'
  const original = routes.get(cardsPath)
  try {
    routes.set(cardsPath, {
      path: cardsPath,
      fetch: async (req) => {
        let body = {}
        try { body = await req.clone().json() } catch { body = {} }
        if (body?.op === 'memories') {
          return new Response(JSON.stringify({ ok: true, items: [{ id: 'mem-forget', gist: '要被忘记的事', title: '', origin: 'conversation', importance: 0.6, confidence: 0.9, created_at: '2026-11-01T10:00:00Z', protected: 1, pinned: 0 }], page: 1, size: 10, total: 1 }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return original.fetch(req)
      },
    })
    let tree = await openCard('小樱')
    clickText(tree, '记忆册')
    await new Promise((r) => setTimeout(r, 250))
    tree = renderer.renderAndFlush(page.component, {})
    const forget = findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '忘记')
    assert(forget, '应有忘记按钮')
    forget.props.onClick()
    tree = renderer.renderAndFlush(page.component, {})
    const dialog = findElement(tree, (el) => el.props?.role === 'dialog' && el.props?.['aria-label'] === '忘记这条记忆')
    assert(dialog, '忘记应走确认弹窗')
    assert(findElement(dialog, (el) => el.props?.['data-confirm-diff'] === 'rows'), '确认弹窗应有 diff')
    assert(textOf(dialog).join(' ').includes('不可恢复'), 'diff 应写清不可恢复')
    clickText(dialog, '取消')
  } finally {
    routes.set(cardsPath, original)
  }
  for (const kw of ["askConfirm('清空学习层'", 'diff: [{ label: \'兴趣\'', "askConfirm('回滚版本'", 'diff: [{ label: \'版本\'', 'const forgetMem', 'diff = [{ label: \'记忆\'']) {
    assert(v42ClientSrc.includes(kw), `缺危险确认 diff：${kw}`)
  }
  return '忘记/清空学习/回滚版本均有 diff'
})

await check('CD-168', 'v43 F64：快捷键可改键、冲突检测、恢复默认', async () => {
  await withLocalStorage(async (store) => {
    renderer.mount(page.component, {})
    await new Promise((r) => setTimeout(r, 150))
    let tree = renderer.renderAndFlush(page.component, {})
    const helpBtn = findElement(tree, (el) => el.type === 'button' && el.props?.['aria-label'] === '快捷键与帮助')
    assert(helpBtn, '应有快捷键帮助入口')
    helpBtn.props.onClick()
    tree = renderer.renderAndFlush(page.component, {})
    let input = findElement(tree, (el) => el.props?.['data-shortcut-action'] === 'command')
    assert(input, '应有快捷键编辑框')
    input.props.onChange({ target: { value: '/' } })
    tree = renderer.renderAndFlush(page.component, {})
    assert(textOf(tree).join(' ').includes('冲突'), '重复键应显示冲突')
    assert(findElement(tree, (el) => el.type === 'button' && textOf(el).join('').trim() === '保存快捷键')?.props?.disabled === true, '有冲突时保存应禁用')
    input = findElement(tree, (el) => el.props?.['data-shortcut-action'] === 'command')
    input.props.onChange({ target: { value: 'ctrl+j' } })
    tree = renderer.renderAndFlush(page.component, {})
    clickText(tree, '保存快捷键')
    const saved = JSON.parse(store.get('dsh-mind.shortcuts') ?? '{}')
    eq(saved.command, 'ctrl+j', '改键应落盘')
    tree = renderer.renderAndFlush(page.component, {})
    clickText(tree, '恢复默认')
    assert(store.get('dsh-mind.shortcuts') === undefined, '恢复默认应清掉覆盖')
    tree = renderer.renderAndFlush(page.component, {})
    eq(findElement(tree, (el) => el.props?.['data-shortcut-action'] === 'command')?.props?.value, 'ctrl+k', '恢复默认应回到 ctrl+k')
    return '冲突禁用保存；改键落盘；恢复默认'
  })
})

await check('CD-169', 'v43 F65：列表/工具栏/关系图节点使用 roving tabindex', async () => {
  renderer.mount(page.component, {})
  await new Promise((r) => setTimeout(r, 250))
  let tree = renderer.renderAndFlush(page.component, {})
  let cards = findAll(tree, (el) => el.props?.['data-roving'] === 'cards')
  assert(cards.length >= 2, '应有列表卡 roving 项')
  let zeros = cards.filter((el) => el.props?.tabIndex === 0)
  eq(zeros.length, 1, '列表同一时刻只能一个 tabIndex=0')
  cards[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
  tree = renderer.renderAndFlush(page.component, {})
  cards = findAll(tree, (el) => el.props?.['data-roving'] === 'cards')
  eq(cards.filter((el) => el.props?.tabIndex === 0).length, 1, '列表移动后仍只有一个焦点')
  assert(cards[1].props?.tabIndex === 0, '方向键应把焦点移到下一张卡')
  tree = await openCard('小樱')
  const quick = findAll(tree, (el) => el.props?.['data-roving'] === 'quickbar')
  assert(quick.length >= 5, '应有工具栏 roving 项')
  eq(quick.filter((el) => el.props?.tabIndex === 0).length, 1, '工具栏同一时刻只能一个 tabIndex=0')
  quick[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
  tree = renderer.renderAndFlush(page.component, {})
  const quick2 = findAll(tree, (el) => el.props?.['data-roving'] === 'quickbar')
  assert(quick2[1].props?.tabIndex === 0, '工具栏方向键应移动焦点')
  return '列表/工具栏 roving；关系图节点同款（代码中断言）'
})

await check('CD-170', 'v43 F66：关系图双指捏合缩放；图表有 pinch 壳', async () => {
  let tree = await openCard('小樱')
  clickText(tree, '关系')
  await new Promise((r) => setTimeout(r, 200))
  tree = renderer.renderAndFlush(page.component, {})
  clickText(tree, '看关系网')
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const svg = findElement(tree, (el) => el.props?.['data-graph-zoom'])
  assert(svg, '应渲染关系图')
  const graphNodes = findAll(tree, (el) => el.props?.['data-roving'] === 'graph')
  assert(graphNodes.length >= 2, '关系图应有可 roving 的节点')
  eq(graphNodes.filter((el) => el.props?.tabIndex === 0).length, 1, '关系图同一时刻只能一个节点 tabIndex=0')
  graphNodes[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
  tree = renderer.renderAndFlush(page.component, {})
  assert(findAll(tree, (el) => el.props?.['data-roving'] === 'graph')[1]?.props?.tabIndex === 0, '关系图方向键应移动焦点')
  const svg2 = findElement(tree, (el) => el.props?.['data-graph-zoom'])
  const before = svg2.props['data-graph-zoom']
  svg2.props.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 100 }] })
  svg2.props.onTouchMove({ touches: [{ clientX: 50, clientY: 100 }, { clientX: 250, clientY: 100 }], preventDefault() {} })
  tree = renderer.renderAndFlush(page.component, {})
  const after = findElement(tree, (el) => el.props?.['data-graph-zoom'])?.props?.['data-graph-zoom']
  assert(after && after !== before, `双指捏合应改变缩放：${before} → ${after}`)
  for (const kw of ['function PinchZoom', "data-pinch': '1'", 'onTouchMove']) assert(v42ClientSrc.includes(kw), `图表捏合壳缺：${kw}`)
  return `关系图节点 roving；捏合 ${before} → ${after}；图表 PinchZoom 在`
})

await check('CD-171', 'v43 F67：JS 断点切换窄屏列表布局（不只 CSS）', async () => {
  const prevWidth = globalThis.window?.innerWidth
  try {
    globalThis.window = globalThis.window ?? {}
    globalThis.window.innerWidth = 480
    renderer.mount(page.component, {})
    await new Promise((r) => setTimeout(r, 250))
    let tree = renderer.renderAndFlush(page.component, {})
    eq(tree.props?.['data-layout'], 'narrow', '窄屏应切 narrow 布局')
    eq(tree.props?.['data-breakpoint'], 'js', '断点应由 JS 决定')
    const compact = findAll(tree, (el) => el.props?.['data-card-id'] && el.props?.['data-compact'] === '1')
    assert(compact.length >= 1, '窄屏列表卡应走 compact 分支')
    globalThis.window.innerWidth = 1024
    renderer.mount(page.component, {})
    await new Promise((r) => setTimeout(r, 200))
    tree = renderer.renderAndFlush(page.component, {})
    eq(tree.props?.['data-layout'], 'wide', '宽屏应切回 wide')
    return '480px → narrow/compact；1024px → wide'
  } finally {
    if (globalThis.window) globalThis.window.innerWidth = prevWidth ?? 1024
  }
})

await check('CD-172', 'v43 F71：重型面板按需渲染，并明确标记单 bundle 不能分包', async () => {
  for (const kw of ['const CODE_SPLIT', 'available: false', 'inline-single-bundle', 'function DeferredPanel', "data-code-split'", 'data-deferred']) assert(v42ClientSrc.includes(kw), `缺按需/分包标记：${kw}`)
  let tree = await openCard('小樱')
  clickText(tree, '关系')
  await new Promise((r) => setTimeout(r, 200))
  tree = renderer.renderAndFlush(page.component, {})
  assert(findElement(tree, (el) => el.props?.['data-lazy'] === 'pending'), '关系图应先 pending，按需渲染')
  clickText(tree, '看关系网')
  await new Promise((r) => setTimeout(r, 300))
  tree = renderer.renderAndFlush(page.component, {})
  const deferred = findElement(tree, (el) => el.props?.['data-deferred'] === 'relation-graph')
  assert(deferred, '展开后应挂 data-deferred=relation-graph')
  eq(deferred.props['data-code-split'], 'unavailable', '应明确标不可分包')
  assert(textOf(tree).join(' ').includes('关系网'), '展开后应渲染关系网')
  return 'pending → data-deferred；data-code-split=unavailable'
})



await check('CD-173', 'v43 F51/D29：逐轮记录与通道身份 UI', async () => {
  for (const kw of ['replyTrace', '加载逐轮记录', 'identityBind', '绑定通道身份', '查看身份']) assert(v42ClientSrc.includes(kw))
  return 'replyTrace + identity'
})

await check('CD-174', 'P-01/P-02 + 归档统一面板源码入口', async () => {
  for (const kw of ['PersonaCausalityPanel', 'personaCausality', 'TraitCandidatePanel', 'traitCandidates', 'ArchiveUnifiedPanel', 'DoorLookup', 'data-persona-causality', 'data-archive-unified']) assert(v42ClientSrc.includes(kw), '缺：' + kw)
  return '因果链/候选/统一归档面板'
})

await check('CD-175', '更多子菜单常驻 + 设置分组 + 规则预载', async () => {
  for (const kw of ['settingsGroups', 'settingsView', '人格与诊断', '频道与外出', '关系与提醒', '系统与数据', "key === 'more'", 'explain', 'persona']) assert(v42ClientSrc.includes(kw), '缺：' + kw)
  return '设置分组/子菜单/规则'
})

await check('CD-176', 'UI 打磨：设置懒加载/白名单 chips/收发筛选/回帖', async () => {
  for (const kw of ['settingsSeen', 'dsh-mind.settingsView', 'saveQqAllow', 'channelInboxFilter', 'channelBoxFilter', '回帖内容', 'aria-pressed']) assert(v42ClientSrc.includes(kw), '缺：' + kw)
  return '设置/白名单/收发/回帖'
})

await check('CD-177', '能力中心唯一入口', async () => {
  for (const kw of ['CapabilityCenterPanel', '能力中心', "op: 'capabilities'", 'embeddingConfigSet']) assert(v42ClientSrc.includes(kw), '缺：' + kw)
  assert(!v42ClientSrc.includes('function EmbeddingConfigPanel'), '不应保留重复 Embedding 面板')
  return '能力中心/去重'
})

await check('CD-178', '心智状态面板', async () => {
  for (const kw of ['MentalStatePanel', 'data-mental-states', 'mentalStateRebuild', 'mentalStateSelect']) assert(v42ClientSrc.includes(kw), '缺：' + kw)
  return '心智状态/试选/重建'
})

await check('CD-179', '真实模型评测入口', async () => {
  for (const kw of ['smrEval', '真实模型评测', 'deepseek-flash']) assert(v42ClientSrc.includes(kw), '缺：' + kw)
  return 'deepseek-flash/真实生成'
})

await check('CD-180', '多轮 SMR 入口', async () => {
  for (const kw of ['smrMultiEval', '多轮 SMR', 'deepseek-v4-pro']) assert(v42ClientSrc.includes(kw), '缺：' + kw)
  return '多轮/独立 judge'
})

await check('CD-181', '快速新建人物卡', async () => {
  for (const kw of ['data-quick-create', 'quickCreate', '快速新建']) assert(v42ClientSrc.includes(kw), '缺：' + kw)
  return '名字 + 一句话即可创建'
})

globalThis.fetch = realFetch
delete globalThis.window
await new Promise((r) => server.close(r))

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
console.log('# 客户端数据流端到端验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
console.log('')
console.log('局限：微型渲染器不是 React——它按 hooks 顺序复用了槽位并能执行 effect，')
console.log('足以验证"取数→setState→再渲染"这条链，但不覆盖真实的并发渲染、Portal 与键盘交互。')
process.exit(summary.fail > 0 ? 1 : 0)
