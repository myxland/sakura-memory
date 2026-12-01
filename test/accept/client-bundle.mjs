#!/usr/bin/env node
/**
 * 客户端 bundle 契约验收（CB 系列）。
 *
 * 为什么需要：客户端能不能在 DSH 里生效，我在这台机器上**无法目视**（要重启 GUI 才能看）。
 * 但有一批错误是纯静态可查的，而且每一条都足以让面板「根本不出现」：
 * - `dsh.client` 缺 declaration / 平台写错；
 * - `dsh.client.inject` 没包含**声明 slot 的那个包**（slot 还不存在就去注册 → 静默失败）；
 * - 页面注册到 `sidebar.panellist`（那是图标列表），真正的页面要注册到 keyed 的 `main`；
 * - 客户端 `fetch('api/…')` 的路径与 Host 注册的路由对不上（404）。
 *
 * 用法：node test/accept/client-bundle.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')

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

const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
const clientRaw = fs.readFileSync(path.join(repo, 'client.js'), 'utf8')
// 剥掉注释，避免扫到文档里的示例文本（第一次就是这么误报的）
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const clientSrc = stripComments(clientRaw)
const hostSrc = fs.readFileSync(path.join(repo, 'lib', 'index.js'), 'utf8')

await check('CB-1', 'package.json 声明了 dsh.client，且 ./client 指向真实文件', async () => {
  assert(pkg.dsh?.client, 'package.json 缺 dsh.client')
  eq(pkg.dsh.client.platform, 'web', 'platform 应为 web')
  const entry = pkg.exports?.['./client']
  assert(entry, 'exports 缺 ./client')
  const file = path.resolve(repo, typeof entry === 'string' ? entry : entry.default)
  assert(fs.existsSync(file), `./client 指向的文件不存在：${file}`)
  return `platform=web；./client → ${path.relative(repo, file)}`
})

await check('CB-2', 'dsh.client.inject 覆盖了我们注册的全部 slot 的拥有者', async () => {
  const inject = pkg.dsh.client.inject ?? []
  // slot 拥有者（从宿主源码确认）：sidebar.panellist → ui-sidebar；main → ui-layout；composer.dock → ui-conversation
  const required = ['@deepseek-ai/dsh-client-ui-sidebar', '@deepseek-ai/dsh-client-ui-layout', '@deepseek-ai/dsh-client-ui-conversation']
  const missing = required.filter((p) => !inject.includes(p))
  eq(missing.length, 0, `inject 缺 ${missing.join(', ')}`)
  return inject.join(', ')
})

await check('CB-3', '模块 id 与包名一致，且 factory 从模块表取 react', async () => {
  assert(/window\.__ModuleLoader__\.load\(\{/.test(clientSrc), '未使用 __ModuleLoader__.load')
  const idm = /id:\s*'([^']+)'/.exec(clientSrc)
  assert(idm, '未找到模块 id')
  eq(idm[1], pkg.name, '模块 id 必须等于包名')
  assert(/require\('react'\)/.test(clientSrc), '应从模块表 require react')
  return `id=${idm[1]}`
})

await check('CB-4', '页面注册到 keyed 的 main，侧栏只放图标入口', async () => {
  assert(/slots\.inject\('main'/.test(clientSrc), '未向 main 注册页面')
  const mainReg = /name:\s*'main',\s*key:\s*'([^']+)'/.exec(clientSrc)
  assert(mainReg, 'main 注册缺 key')
  const panelReg = /name:\s*'sidebar\.panellist',\s*id:\s*'([^']+)'/.exec(clientSrc)
  assert(panelReg, 'sidebar.panellist 注册缺 id')
  eq(panelReg[1], mainReg[1], 'panellist 的 id 与 main 的 key 必须一致（否则点开是空页）')
  assert(/label:\s*\(\)\s*=>/.test(clientSrc), 'sidebar.panellist 的 label 必须是函数')
  return `main.key = panellist.id = ${mainReg[1]}；label 为函数`
})

await check('CB-5', '客户端 fetch 的路径与 Host 注册的路由一一对应', async () => {
  const fetched = [
    ...[...clientSrc.matchAll(/fetch\(\s*'([^']+)'/g)].map((m) => m[1]),
    ...[...clientSrc.matchAll(/call\(\s*'([^']+)'/g)].map((m) => m[1]),
  ]
  const registered = [...hostSrc.matchAll(/path:\s*'\/(api\/[a-z0-9\-_/]+)'/g)].map((m) => '/' + m[1])
  assert(fetched.length > 0, '客户端没有 fetch 调用')
  assert(registered.length > 0, 'Host 没有注册路由')
  for (const f of fetched) {
    const norm = '/' + f.replace(/^\//, '')
    assert(registered.includes(norm), `客户端请求 ${f} 但 Host 没有对应路由（registered: ${registered.join(', ')}）`)
  }
  return `fetch ${fetched.length} 条，全部命中 Host 路由（${registered.length} 条）`
})

await check('CB-6', '不直接改 document.body、不挂全局副作用（portal 目标除外）', async () => {
  // 宿主文档要求浮层 portal 到 body；所以只允许 createPortal(..., document.body)，
  // 禁止 appendChild / innerHTML / classList 这类直接改动。
  const bad = [/document\.body\s*\.\s*(appendChild|append|prepend|innerHTML|className|classList|style)/]
  for (const re of bad) assert(!re.test(clientSrc), `不得直接改 document.body：${re}`)
  assert(!/window\.(?!__ModuleLoader__)\w+\s*=/.test(clientSrc), '不得往 window 上挂全局')
  return '未发现全局副作用（portal 到 body 是允许的）'
})

await check('CB-7', '浮层必须 portal 到 body（否则被 transform 祖先当参照，位置会偏）', async () => {
  assert(/createPortal/.test(clientSrc), '应使用 createPortal')
  const uses = [...clientSrc.matchAll(/portal\(/g)].length
  assert(uses >= 2, `至少两处浮层应 portal（dock / ⓘ 说明），实际 ${uses}`)
  return `portal 调用 ${uses} 处`
})

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 客户端 bundle 契约验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
process.exit(summary.fail > 0 ? 1 : 0)
