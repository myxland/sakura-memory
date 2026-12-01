#!/usr/bin/env node
/** A+B 独立壳（DIST）验收：文件、安全配置、URL 可覆盖。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('DIST-1', '独立壳存在且默认安全配置', async () => {
  const main = fs.readFileSync(path.join(root, 'desktop/main.js'), 'utf8')
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'desktop/package.json'), 'utf8'))
  assert(pkg.main === 'main.js', 'main 入口')
  assert(main.includes("nodeIntegration: false"), 'nodeIntegration 必须 false')
  assert(main.includes("contextIsolation: true"), 'contextIsolation 必须 true')
  assert(main.includes("sandbox: true"), 'sandbox 必须 true')
  assert(main.includes('DSH_WEB_URL'), 'URL 可覆盖')
  assert(main.includes('setWindowOpenHandler'), '外链拦截')
  return '安全壳'
})

await check('DIST-2', '安装器配置存在（electron-builder）', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'desktop/package.json'), 'utf8'))
  assert(pkg.build && pkg.build.appId, 'build.appId')
  assert(pkg.build.win && Array.isArray(pkg.build.win.target) && pkg.build.win.target.includes('nsis'), 'nsis')
  assert(String(pkg.scripts.dist || '').includes('electron-builder'), 'dist 脚本')
  return '安装器配置'
})

await check('DIST-3', '角色 IP 声明存在', async () => {
  const notice = fs.readFileSync(path.join(root, 'desktop/IP-NOTICE.md'), 'utf8')
  assert(notice.includes('非官方') && notice.includes('CLAMP'), '声明')
  assert(notice.includes('不销售'), '边界')
  return 'IP 声明'
})

await check('DIST-4', '插件包清单可分发', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert(Array.isArray(pkg.files) && pkg.files.includes('lib'), 'files.lib')
  assert(pkg.dsh && pkg.dsh.bundle && pkg.dsh.bundle.patch, 'dsh.bundle.patch')
  assert(fs.existsSync(path.join(root, pkg.dsh.bundle.patch)), 'patch 文件存在')
  assert(pkg.dsh.client && pkg.dsh.client.inject, 'client.inject')
  return '包清单'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 独立壳（DIST）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
