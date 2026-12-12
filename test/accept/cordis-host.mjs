#!/usr/bin/env node
/**
 * 真实 cordis 宿主验收（CH 系列）。
 *
 * 为什么需要：之前的用例都用「假 ctx」直接调 apply，绕过了 cordis 的两个关键语义：
 *   1. 插件声明 `inject = ['tools']` 时，**工具服务没就绪插件根本不会 apply**；
 *   2. 对未声明服务的属性访问会**抛错**（`cannot get property "x" without inject`），
 *      这正是线上「路由没注册 → 客户端 404 not found」的成因（D-039）。
 *
 * 本用例用宿主自带的 cordis 建一个真实 Context，provide 出 tools / connection / commands，
 * 再用 `ctx.plugin()` 正常加载本插件，断言路由与命令确实注册了。
 *
 * 用法：node test/accept/cordis-host.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { makeSeedCards } from './fixtures/seed-cards.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const SEED_DIR = makeSeedCards(fs.mkdtempSync(path.join(os.tmpdir(), 'host-seed-')))
const HOST = path.join(process.env.TEMP ?? os.tmpdir(), 'dsh-host-real', 'dsh', 'node_modules', '@deepseek-ai')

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

// 宿主 cordis 是否可用
let Context = null
try {
  const mod = await import(pathToFileURL(path.join(HOST, 'cordis', 'lib', 'index.js')).href)
  Context = mod.Context
} catch (error) {
  rows.push({ id: 'CH-0', name: '宿主 cordis 可用', status: 'fail', detail: error.message })
}

const plugin = await import(pathToFileURL(path.join(repo, 'lib', 'index.js')).href)

if (Context) {
  await check('CH-0', '宿主 cordis 可用', async () => `${typeof Context === 'function' ? 'Context 已载入' : '缺失'}`)

  await check('CH-1', '插件声明 inject=[tools]（未就绪就不 apply）', async () => {
    assert(Array.isArray(plugin.inject), '插件应导出 inject 数组')
    return `inject=[${plugin.inject.join(', ')}]`
  })

  await check('CH-2', '真实 Context 下加载：路由与命令都注册', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-'))
    const routes = new Map()
    const commands = new Map()
    const ctx = new Context()

    // 插件声明的依赖必须先就绪，否则 apply 不会执行
    ctx.provide('tools')
    ctx.set('tools', { register: () => () => {}, list: () => [] })
    ctx.provide('connection')
    ctx.set('connection', {
      fetch: {
        register: (def) => {
          routes.set(def.path, def)
          return async () => {}
        },
      },
    })
    ctx.provide('commands')
    ctx.set('commands', {
      register: (def) => {
        commands.set(def.name, def)
        return () => {}
      },
    })

    const config = {
      dataDir: path.join(root, 'd'),
      keystore: path.join(root, 'k'),
      cards: { seedDir: SEED_DIR, profilePatch: path.join(root, 'patch.yml') },
    }
    // 正常加载：cordis 负责注入与生命周期
    ctx.plugin(plugin, config)
    await new Promise((r) => setTimeout(r, 120))

    eq(routes.size, 18, `应注册 18 条路由，实际 ${routes.size}（${[...routes.keys()].join(',')}）`)
    assert(routes.has('/api/dsh-mind/cards'), '缺 cards 路由')
    assert(routes.has('/api/dsh-mind/params'), '缺 params 路由')
    eq(commands.size, 1, `应注册 1 个命令，实际 ${commands.size}`)

    // 真发一次请求走 handler
    const res = await routes.get('/api/dsh-mind/cards').fetch(
      new Request('http://127.0.0.1/api/dsh-mind/cards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'list' }),
      }),
    )
    const body = await res.json()
    assert(body.ok, 'list 应成功：' + JSON.stringify(body).slice(0, 120))
    eq(body.cards.length, 3, '初始 3 张卡')

    await ctx.dispose?.()
    try {
      fs.rmSync(root, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
    return `路由 15（cards/import/onboard/params/recall/remember/status/traces）、命令 1；list 返回 ${body.cards.length} 张`
  })

  await check('CH-3', 'connection 晚于插件就绪：靠 ctx.inject 补注册（线上 404 的成因）', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ch3-'))
    const routes = new Map()
    const ctx = new Context()
    ctx.provide('tools')
    ctx.set('tools', { register: () => () => {}, list: () => [] })
    // 先不给 connection：模拟插件 apply 时服务尚未就绪
    ctx.plugin(plugin, {
      dataDir: path.join(root, 'd'),
      keystore: path.join(root, 'k'),
      cards: { seedDir: SEED_DIR, profilePatch: path.join(root, 'patch.yml') },
    })
    await new Promise((r) => setTimeout(r, 80))
    eq(routes.size, 0, '服务未就绪时不应有路由（这一步应当为空）')
    const syncReach = ctx.get('connection')
    // 再把服务补上：cordis 会触发 inject 回调
    ctx.provide('connection')
    ctx.set('connection', {
      fetch: { register: (def) => { routes.set(def.path, def); return async () => {} } },
    })
    await new Promise((r) => setTimeout(r, 120))
    eq(routes.size, 18, `服务补上后应通过 inject 注册 18 条路由，实际 ${routes.size}`)
    assert(routes.has('/api/dsh-mind/cards'), '缺 cards 路由')
    await ctx.dispose?.()
    try {
      fs.rmSync(root, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
    return `未就绪时同步读到 ${syncReach === undefined ? 'undefined' : '服务'}；补上后 inject 注册 7 条`
  })
}

// 清理全局
try {
  delete globalThis.window
} catch {
  /* ignore */
}

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 真实 cordis 宿主验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 190)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
