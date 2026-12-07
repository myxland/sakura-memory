#!/usr/bin/env node
/**
 * 客户端 bundle 的**运行时**验收（CR 系列）。
 *
 * 静态契约（CB 系列）只能证明"写对了名字"；白屏最常见的死法是**渲染时抛错**
 * （宿主文档：a throwing component blanks your slot entry）。
 *
 * 这里用最小 React 替身把真实 `client.js` 跑一遍：
 *   1. 造 `window.__ModuleLoader__`，真实 `import()` 这个文件；
 *   2. 用假 `require('react')` 执行 factory，拿到 { inject, apply }；
 *   3. 用假 slots 服务跑 apply，收集注册项；
 *   4. **逐个调用组件函数**（相当于首次渲染），断言不抛错、且产出了预期文案。
 *
 * 用法：node test/accept/client-runtime.mjs
 * 退出码：0 全过；1 有失败。
 *
 * 局限（必须写明）：替身不跑 effect、不做真实 DOM 渲染，所以它证明的是
 * 「模块能加载 + apply 能注册 + 组件函数不抛错」，**不证明**面板在 GUI 里长什么样。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

if (typeof globalThis.localStorage === 'undefined') globalThis.localStorage = { getItem: (k) => (k === 'dsh-mind.personaMode' ? '0' : null), setItem: () => {}, removeItem: () => {} }
const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const clientFile = path.join(repo, 'client.js')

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

/** 最小 React 替身：state/effect 都退化，createElement 只记录树 */
function makeStubReact() {
  const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children })
  return {
    createElement,
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
    Fragment: 'Fragment',
  }
}

/** 把元素树拍平成文本，便于断言文案 */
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

/** 加载客户端模块（需要先有 window.__ModuleLoader__） */
async function loadClient() {
  const captured = []
  globalThis.window = {
    __ModuleLoader__: {
      load(def) {
        captured.push(def)
      },
    },
  }
  const url = pathToFileURL(clientFile).href + `?t=${Date.now()}`
  await import(url)
  assert(captured.length === 1, `应只调用一次 __ModuleLoader__.load，实际 ${captured.length}`)
  return captured[0]
}

let loaded = null
await check('CR-1', '真实加载 client.js 并调用 __ModuleLoader__.load', async () => {
  loaded = await loadClient()
  const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
  eq(loaded.id, pkg.name, '模块 id 必须等于包名')
  assert(typeof loaded.factory === 'function', 'factory 必须是函数')
  return `id=${loaded.id}`
})

let mod = null
await check('CR-2', 'factory(require) 返回 { inject, apply }', async () => {
  const React = makeStubReact()
  const fakeRequire = (name) => {
    if (name === 'react') return React
    throw new Error(`未预期的模块：${name}`)
  }
  mod = loaded.factory(fakeRequire)
  assert(mod && typeof mod.apply === 'function', 'apply 必须是函数')
  assert(Array.isArray(mod.inject), 'inject 必须是数组')
  return `inject=[${mod.inject.join(', ')}]`
})

const registrations = []
await check('CR-3', 'apply() 注册 3 个 slot，无异常', async () => {
  const ctx = {
    slots: {
      inject: (name, cb) => {
        cb()
        return () => {}
      },
      register: (opts, component) => {
        registrations.push({ opts, component })
        return () => {}
      },
    },
  }
  mod.apply(ctx)
  eq(registrations.length, 3, `应注册 3 个 slot，实际 ${registrations.length}`)
  const names = registrations.map((r) => r.opts.name).sort()
  eq(JSON.stringify(names), JSON.stringify(['conversation.composer.dock', 'main', 'sidebar.panellist']), 'slot 名不对')
  return names.join(', ')
})

await check('CR-4', '页面组件能渲染（不抛错）且含关键文案', async () => {
  const page = registrations.find((r) => r.opts.name === 'main')
  assert(page, '缺少 main 页面注册')
  assert(typeof page.component === 'function', 'main 的组件必须是函数')
  let tree
  try {
    tree = page.component({})
  } catch (error) {
    throw new Error(`页面组件渲染抛错：${error.message}`)
  }
  const text = textOf(tree).join(' ')
  for (const kw of ['人物卡', '参数', '刷新']) {
    assert(text.includes(kw), `页面文案缺「${kw}」：${text.slice(0, 120)}`)
  }
  return `渲染出 ${textOf(tree).length} 段文本，含"人物卡/参数/刷新"`
})

await check('CR-5', '侧栏图标组件能渲染（不抛错）', async () => {
  const icon = registrations.find((r) => r.opts.name === 'sidebar.panellist')
  assert(icon, '缺少 sidebar.panellist 注册')
  eq(typeof icon.opts.label, 'function', 'label 必须是函数')
  eq(icon.opts.label(), '人物卡管理', 'label 文案')
  let tree
  try {
    tree = icon.component({ size: 0.5 })
  } catch (error) {
    throw new Error(`图标组件渲染抛错：${error.message}`)
  }
  assert(textOf(tree).length > 0, '图标应产出内容')
  return `label=「人物卡管理」；图标文本=${textOf(tree).join('')}`
})

await check('CR-6', '输入区面板：普通会话不显示，且渲染不抛错', async () => {
  const dock = registrations.find((r) => r.opts.name === 'conversation.composer.dock')
  assert(dock, '缺少 composer.dock 注册')
  let tree
  try {
    tree = dock.component({})
  } catch (error) {
    throw new Error(`dock 组件渲染抛错：${error.message}`)
  }
  // 没有 sessionId / 既不是卡模式也不是房间模式 → 不渲染
  assert(tree === null || tree === undefined, `普通会话不应渲染 dock：${JSON.stringify(tree)?.slice(0, 80)}`)
  return '普通会话隐藏 dock'
})

// 清理全局，避免影响同进程后续用例
try {
  delete globalThis.window
} catch {
  /* ignore */
}

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 客户端 bundle 运行时验收（最小 React 替身）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
console.log('')
console.log('局限：替身不跑 effect、不做真实 DOM 渲染——只证明「能加载 / 能注册 / 组件不抛错」，不证明 GUI 里的样子。')
process.exit(summary.fail > 0 ? 1 : 0)
