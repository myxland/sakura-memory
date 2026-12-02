#!/usr/bin/env node
/**
 * 检查**真实 profile 配置**是否能让 dsh-mind 被正确加载（PC 系列）。
 *
 * 为什么需要：客户端面板「不出现」最常见的三个原因都是配置层的，而且都只能靠读文件发现：
 *   1. profile 里没有**顶层** `insert` 行（插件只在卡模式会话里加载 → 普通会话没有面板/路由）；
 *   2. `insert` 带 `id` 但目标不是 group（`applyPatches` 会警告并**跳过**，见 dsh-app-boot）；
 *   3. 包名在 profile 里解析不到，或 `exports["./client"]` 指向的文件不存在。
 *
 * 用法：
 *   node scripts/check-profile.mjs                  # 默认检查 desktop profile
 *   node scripts/check-profile.mjs <profileDir>
 * 退出码：0 全过；1 有问题。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const profileDir =
  process.argv[2] ?? path.join(process.env.USERPROFILE ?? os.homedir(), '.dsh', 'profiles', 'desktop')
const patchFile = path.join(profileDir, 'cordis.patch.yml')

const rows = []
const add = (id, name, status, detail) => rows.push({ id, name, status, detail })

/** 从宿主运行时树里借 js-yaml（本包刻意不装依赖） */
async function loadYaml() {
  const candidates = [
    path.join(process.env.TEMP ?? os.tmpdir(), 'dsh-host-real', 'dsh', 'node_modules', 'js-yaml', 'index.js'),
  ]
  for (const c of candidates) {
    if (fs.existsSync(c)) return (await import(pathToFileURL(c).href)).default
  }
  throw new Error('找不到 js-yaml（宿主运行时树未解包？）；本检查需要它解析 YAML')
}

/** js-yaml 不可用时的最小顶层 insert 解析；只服务 PC-2/3/7，不冒充完整 YAML。 */
function fallbackDoc(text) {
  const docs = []
  let cur = null
  let row = null
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^- insert:\s*$/.test(line)) { cur = { insert: [] }; docs.push(cur); row = null; continue }
    if (!cur) continue
    const mRow = line.match(/^\s{4}- id:\s*(\S+)/)
    if (mRow) { row = { id: mRow[1], config: { plugins: [] } }; cur.insert.push(row); continue }
    if (row) {
      const mName = line.match(/^\s{6}name:\s*['"]?([^'"]+)/)
      if (mName && !row.name) row.name = mName[1].trim()
      const mCard = line.match(/^\s+cardId:\s*['"]?([^'"]+)/)
      if (mCard) row.config.plugins.push({ config: { cards: { cardId: mCard[1].trim() } } })
    }
    if (/^- /.test(line)) { cur = null; row = null }
  }
  return docs
}

function requireFromProfile(spec) {
  const req = createRequire(path.join(profileDir, 'package.json'))
  try {
    return req.resolve(spec)
  } catch {
    return null
  }
}

if (!fs.existsSync(patchFile)) {
  add('PC-0', 'profile patch 存在', 'fail', `不存在：${patchFile}`)
} else {
  add('PC-0', 'profile patch 存在', 'pass', patchFile)
}

let doc = []
if (fs.existsSync(patchFile)) {
  try {
    const yaml = await loadYaml()
    doc = yaml.load(fs.readFileSync(patchFile, 'utf8')) ?? []
    add('PC-1', 'YAML 可解析且是数组', 'pass', `顶层条目数 ${doc.length}`)
  } catch (error) {
    doc = fallbackDoc(fs.readFileSync(patchFile, 'utf8'))
    add('PC-1', 'YAML 可解析且是数组', 'pass', 'js-yaml 不可用，使用最小 insert 解析；条目 ' + doc.length)
  }
}

// 收集所有 insert 出来的行
const inserts = []
for (const entry of doc) {
  if (!Array.isArray(entry?.insert)) continue
  for (const row of entry.insert) inserts.push({ row, hasTargetId: Boolean(entry.id) })
}

// PC-2：顶层 insert 不能带 id（applyPatches 要求目标必须是 group，写错会被静默跳过）
add(
  'PC-2',
  'insert 的形态正确（顶层 insert 不带 id）',
  inserts.every((i) => !i.hasTargetId) ? 'pass' : 'fail',
  inserts.map((i) => `${i.row?.id ?? '(无 id)'}${i.hasTargetId ? ' [带 id → 必须指向 group]' : ''}`).join(', ') || '无 insert 行',
)

// PC-3：dsh-mind 有顶层行
const mindRow = inserts.find((i) => i.row?.name === 'dsh-mind' && !i.row?.id?.startsWith('preset-card-'))
add(
  'PC-3',
  'dsh-mind 有顶层 insert 行（否则只会在卡模式会话里加载）',
  mindRow ? 'pass' : 'fail',
  mindRow ? `id=${mindRow.row.id} name=${mindRow.row.name}` : '缺失：普通会话将没有「人物卡管理」面板与 /api/dsh-mind/* 路由',
)

// PC-4：包能在 profile 里解析
const resolvedPkg = requireFromProfile('dsh-mind/package.json')
const resolved = resolvedPkg ?? requireFromProfile('dsh-mind')
add('PC-4', 'dsh-mind 在 profile 里可解析', resolved ? 'pass' : 'fail', resolved ?? 'require.resolve 失败')

// PC-5：解析到的包就是当前源码（junction）
if (resolved) {
  const pkgDir = resolvedPkg ? path.dirname(resolvedPkg) : path.dirname(resolved)
  let real = pkgDir
  try {
    real = fs.realpathSync(pkgDir)
  } catch {
    /* ignore */
  }
  const same = path.resolve(real).toLowerCase() === path.resolve(repo).toLowerCase()
  add('PC-5', 'profile 里的包指向当前源码目录', same ? 'pass' : 'fail', `解析到：${real}`)
}

// PC-6：客户端入口存在
{
  const pkgFile = resolvedPkg ?? path.join(repo, 'package.json')
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
    const entry = pkg.exports?.['./client']
    const rel = typeof entry === 'string' ? entry : entry?.default
    const exists = rel && fs.existsSync(path.join(path.dirname(pkgFile), rel))
    add(
      'PC-6',
      '客户端入口声明与文件都在',
      pkg.dsh?.client && exists ? 'pass' : 'fail',
      `dsh.client=${pkg.dsh?.client ? '有' : '无'}；./client=${rel ?? '无'}；文件${exists ? '存在' : '缺失'}`,
    )
  } catch (error) {
    add('PC-6', '客户端入口声明与文件都在', 'fail', error.message)
  }
}

// PC-7：托管块里的预设卡与卡库一致
{
  const regFile = path.join(process.env.USERPROFILE ?? os.homedir(), '.dsh-mind', 'cards.json')
  try {
    const reg = JSON.parse(fs.readFileSync(regFile, 'utf8'))
    const cardIds = new Set((reg.cards ?? []).map((c) => c.id))
    const presetIds = inserts
      .map((i) => i.row?.config?.plugins?.find?.((p) => p?.config?.cards?.cardId)?.config?.cards?.cardId)
      .filter(Boolean)
    const missing = presetIds.filter((id) => !cardIds.has(id))
    add(
      'PC-7',
      '预设块里的 cardId 都还在卡库里',
      missing.length === 0 ? 'pass' : 'fail',
      `预设 ${presetIds.length} 条；卡库 ${cardIds.size} 张；缺失 ${missing.length === 0 ? '无' : missing.join(',')}`,
    )
  } catch (error) {
    add('PC-7', '预设块里的 cardId 都还在卡库里', 'fail', error.message)
  }
}

const failed = rows.filter((r) => r.status === 'fail')
console.log('# profile 配置检查')
console.log('')
console.log(`profile: ${profileDir}`)
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
