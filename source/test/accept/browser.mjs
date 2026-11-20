#!/usr/bin/env node
/** Edge 浏览器外出（BROWSER）验收：用假 launcher，不启动真实浏览器。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openLogin, fetchHtml, browserStatus, closeBrowser, readCookies, edgeProfileDir } from '../../lib/world/browser.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

function fakeLauncher(html) {
  const calls = []
  const ctx = {
    pages: () => [page],
    newPage: async () => page,
    close: async () => { calls.push('close') },
    cookies: async () => [{ name: 'BDUSS', value: 'abc' }, { name: 'foo', value: 'bar' }],
  }
  const page = {
    goto: async (url) => { calls.push('goto:' + url) },
    content: async () => html,
    close: async () => { calls.push('page-close') },
    waitForTimeout: async () => {},
  }
  return { ctx, calls, launch: async (dir) => ctx }
}

await check('BROWSER-1', '打开登录窗口：Edge 有头，停在目标 URL', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-'))
  const { calls, launch } = fakeLauncher('<html></html>')
  const r = await openLogin(edgeProfileDir(path.join(root, 'd')), { launch })
  assert(r.ok, '应成功')
  assert(calls.some((x) => x.startsWith('goto:https://tieba.baidu.com')), '应导航到贴吧：' + calls.join(','))
  eq(browserStatus(edgeProfileDir(path.join(root, 'd'))).open, true, '缓存已开')
  await closeBrowser(edgeProfileDir(path.join(root, 'd')))
  eq(browserStatus(edgeProfileDir(path.join(root, 'd'))).open, false, '关闭后无缓存')
  fs.rmSync(root, { recursive: true, force: true })
  return '登录窗口'
})

await check('BROWSER-2', '抓页面：返回 HTML 并关页', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw2-'))
  const html = '<html><body><li class="j_thread_list" data-field="{&quot;id&quot;:1,&quot;title&quot;:&quot;t&quot;}"></li></body></html>'
  const { calls, launch } = fakeLauncher(html)
  const out = await fetchHtml(edgeProfileDir(path.join(root, 'd')), 'https://tieba.baidu.com/f?kw=x', { launch })
  eq(out, html, 'HTML 原样')
  assert(calls.includes('page-close'), '应关页')
  await closeBrowser(edgeProfileDir(path.join(root, 'd')))
  fs.rmSync(root, { recursive: true, force: true })
  return '抓取'
})

await check('BROWSER-3', '缺 playwright / 启动失败给明确错误', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw3-'))
  const launch = async () => { const e = new Error('playwright_missing'); e.code = 'PLAYWRIGHT_MISSING'; throw e }
  let code = null
  try { await openLogin(edgeProfileDir(path.join(root, 'd')), { launch }) } catch (e) { code = e.code }
  eq(code, 'PLAYWRIGHT_MISSING', '错误码')
  fs.rmSync(root, { recursive: true, force: true })
  return '缺依赖报错'
})

  await check('BROWSER-4', '从已打开窗口读取登录 Cookie', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw4-'))
    const { launch } = fakeLauncher('<html></html>')
    await openLogin(edgeProfileDir(path.join(root, 'd')), { launch })
    const r = await readCookies(edgeProfileDir(path.join(root, 'd')))
    assert(r.ok && r.hasLogin, '应识别登录：' + JSON.stringify(r))
    assert(r.cookie.includes('BDUSS=abc') && r.cookie.includes('foo=bar'), 'Cookie 头')
    await closeBrowser(edgeProfileDir(path.join(root, 'd')))
    fs.rmSync(root, { recursive: true, force: true })
    return '读取 Cookie'
  })


const failed = rows.filter((r) => r.status === 'fail')
console.log('# Edge 浏览器（BROWSER）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
