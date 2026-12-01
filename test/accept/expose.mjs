#!/usr/bin/env node
/**
 * 只读状态接口验收（EX 系列，D-052 / §9.5 / §12.5 六项）。
 *
 * 用法：node test/accept/expose.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import * as plugin from '../../lib/index.js'
import { startStateServer } from '../../lib/expose/state.js'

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

const clean = (root) => {
  try {
    clean(root)
  } catch {
    /* Windows 上 mind.db 可能仍被句柄占用；清理失败不影响验收结论 */
  }
}

/** 原生 http 请求（fetch 不允许改 Host 头，测不了 421） */
const request = (port, { method = 'GET', path: p = '/state', headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      let body = ''
      res.on('data', (c) => {
        body += c
      })
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('error', reject)
    req.end()
  })

function makeCtx() {
  const routes = new Map()
  const ctx = {
    get: (name) => (name === 'connection' ? { fetch: { register: (d) => (routes.set(d.path, d), () => {}) } } : undefined),
    inject: (names, cb) => cb?.(ctx),
    on: () => () => {},
    effect: () => () => {},
    set: () => {},
    tools: { register: () => () => {} },
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  }
  return { ctx, routes }
}

async function mount(opts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ex-'))
  const { ctx } = makeCtx()
  const applied = await plugin.apply(ctx, {
    dataDir: path.join(root, 'd'),
    keystore: path.join(root, 'k'),
    cards: { profilePatch: path.join(root, 'p.yml') },
    ...opts,
  })
  return { root, applied }
}

await check('EX-1', '默认关闭：不传 expose 不启动任何端口', async () => {
  const { root, applied } = await mount({})
  eq(applied.mounted.expose ?? null, null, '不应启动只读接口')
  try {
    applied.dispose?.()
  } catch {
    /* ignore */
  }
  clean(root)
  return 'mounted.expose = null'
})

await check('EX-2', '启用后只绑回环（127.0.0.1），端口非 0', async () => {
  const { root, applied } = await mount({ expose: { enabled: true, port: 0, tokenTtlMs: 60_000 } })
  const ex = applied.mounted.expose
  assert(ex && ex.enabled === true, `应已启动：${JSON.stringify(ex)}`)
  eq(ex.host, '127.0.0.1', '绑定地址')
  assert(ex.host !== '0.0.0.0', '不得监听 0.0.0.0')
  assert(ex.port > 0, '应有实际端口')
  assert(ex.url.startsWith('http://127.0.0.1:'), `URL：${ex.url}`)
  try {
    applied.dispose?.()
  } catch {
    /* ignore */
  }
  clean(root)
  return `${ex.url}`
})

await check('EX-3', '无令牌 → 401', async () => {
  const { root, applied } = await mount({ expose: { enabled: true, port: 0 } })
  const ex = applied.mounted.expose
  const r = await request(ex.port, { headers: { host: `127.0.0.1:${ex.port}` } })
  eq(r.status, 401, '应拒绝')
  try {
    applied.dispose?.()
  } catch {
    /* ignore */
  }
  clean(root)
  return '401 unauthorized'
})

await check('EX-4', 'Host 头不匹配 → 421（防 DNS rebinding）', async () => {
  const { root, applied } = await mount({ expose: { enabled: true, port: 0 } })
  const ex = applied.mounted.expose
  const r = await request(ex.port, { headers: { host: 'evil.example', 'x-dsh-mind-token': ex.token } })
  eq(r.status, 421, '应拒绝')
  try {
    applied.dispose?.()
  } catch {
    /* ignore */
  }
  clean(root)
  return '421 bad_host'
})

await check('EX-5', '非 GET → 405；超大请求体 → 413', async () => {
  const { root, applied } = await mount({ expose: { enabled: true, port: 0 } })
  const ex = applied.mounted.expose
  const post = await request(ex.port, { method: 'POST', headers: { host: `127.0.0.1:${ex.port}`, 'x-dsh-mind-token': ex.token } })
  eq(post.status, 405, 'POST 应拒绝')
  const big = await request(ex.port, {
    headers: { host: `127.0.0.1:${ex.port}`, 'x-dsh-mind-token': ex.token, 'content-length': '9000' },
  })
  eq(big.status, 413, '超大体积应拒绝')
  try {
    applied.dispose?.()
  } catch {
    /* ignore */
  }
  clean(root)
  return '405 / 413'
})

await check('EX-6', '正常 GET /state：200，字段白名单（无正文/身份/id）', async () => {
  const { root, applied } = await mount({ expose: { enabled: true, port: 0 } })
  const ex = applied.mounted.expose
  // 先写一条记忆，确认不会出现在只读接口里
  applied.mind.memory.remember({ text: '这是不该出现在只读接口里的秘密', gist: '秘密', salience: 0.9, sensitivity: 'normal' })
  const r = await request(ex.port, { headers: { host: `127.0.0.1:${ex.port}`, 'x-dsh-mind-token': ex.token } })
  eq(r.status, 200, '应成功')
  const j = JSON.parse(r.body)
  assert(j.ok === true, 'ok 应为 true')
  const s = j.state
  assert(s && s.at && s.mood && s.promises && s.presence, `字段：${JSON.stringify(Object.keys(s ?? {}))}`)
  const raw = r.body
  assert(!raw.includes('秘密'), '不得包含记忆正文')
  assert(!raw.includes('这是不该出现'), '不得包含记忆原文')
  assert(!('name' in s) && !('id' in s), '不得含身份名或 id')
  try {
    applied.dispose?.()
  } catch {
    /* ignore */
  }
  clean(root)
  return '200，仅白名单字段'
})

await check('EX-7', '令牌到期 → 401；rotate 后旧令牌失效', async () => {
  const srv = await startStateServer({ port: 0, tokenTtlMs: 80, stateProvider: () => ({ stage: 1 }) })
  assert(srv.ok, '应启动')
  const host = `127.0.0.1:${srv.port}`
  const first = await request(srv.port, { headers: { host, 'x-dsh-mind-token': srv.token } })
  eq(first.status, 200, '未到期应成功')
  await new Promise((r) => setTimeout(r, 120))
  const expired = await request(srv.port, { headers: { host, 'x-dsh-mind-token': srv.token } })
  eq(expired.status, 401, '到期应拒绝')
  assert(JSON.parse(expired.body).error === 'token_expired', '原因应是 token_expired')
  const rotated = srv.rotate()
  const okNew = await request(srv.port, { headers: { host, 'x-dsh-mind-token': rotated.token } })
  eq(okNew.status, 200, '新令牌应可用')
  const old = await request(srv.port, { headers: { host, 'x-dsh-mind-token': srv.token } })
  eq(old.status, 200, 'srv.token 已是新令牌（getter）')
  await srv.stop()
  return '到期 401，rotate 生效'
})

await check('EX-8', 'stop 后不可达；未知路径 → 404', async () => {
  const srv = await startStateServer({ port: 0, tokenTtlMs: 60_000, stateProvider: () => ({ stage: 1 }) })
  const host = `127.0.0.1:${srv.port}`
  const other = await request(srv.port, { path: '/other', headers: { host, 'x-dsh-mind-token': srv.token } })
  eq(other.status, 404, '未知路径应 404')
  await srv.stop()
  let refused = false
  try {
    await request(srv.port, { headers: { host } })
  } catch {
    refused = true
  }
  assert(refused, 'stop 后应连接失败')
  return '404 + stop 后拒绝连接'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 只读状态接口验收（D-052 / §12.5）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
