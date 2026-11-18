#!/usr/bin/env node
/**
 * 把卡库恢复到"初始状态"：解绑所有卡 + 删除每张卡的记忆目录 + 重新同步模式声明。
 *
 * 用法：
 *   node scripts/reset-cards.mjs [--dry] [--no-sync] [--root <数据根>] [--patch <profile patch 路径>]
 *
 * 安全前提：
 * - 改 cards.json 前先备份成 cards.json.bak-<时间>；
 * - 只删 `cards/<id>/data`（每张卡自己的尘世），不动卡本体 `.md`；
 * - 模式声明只改写受管块（BEGIN/END 之间），用户手写的行不碰。
 */

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createCardLibrary } from '../lib/cards/library.js'
import { syncPresetBlock, profilePatchPath } from '../lib/cards/presets.js'

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i >= 0 ? process.argv[i + 1] : d
}
const dry = process.argv.includes('--dry')
const noSync = process.argv.includes('--no-sync')
const root = path.resolve(arg('--root', path.join(os.homedir(), '.dsh-mind')))
const patchPath = path.resolve(arg('--patch', profilePatchPath()))

const lib = createCardLibrary({ root })
const before = lib.list()

console.log(`数据根：${root}`)
console.log(`profile patch：${patchPath}`)
console.log('')
console.log('| 卡 | 之前 | 记忆目录大小 |')
console.log('|---|---|---|')
const sizes = []
for (const c of before) {
  const dir = lib.dataDirOf(c.id)
  let bytes = 0
  try {
    for (const f of fs.readdirSync(dir)) {
      try {
        bytes += fs.statSync(path.join(dir, f)).size
      } catch {
        /* ignore */
      }
    }
  } catch {
    bytes = 0
  }
  sizes.push({ card: c, dir, bytes })
  console.log(`| ${c.name} | ${c.sessionId ? '绑定 ' + c.sessionId.slice(0, 12) : '未绑定'} | ${(bytes / 1024).toFixed(1)} KB |`)
}
console.log('')

if (dry) {
  console.log('--dry：未做任何修改。')
  process.exit(0)
}

// 1) 备份注册表
const regPath = path.join(root, 'cards.json')
if (fs.existsSync(regPath)) {
  const bak = `${regPath}.bak-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`
  fs.copyFileSync(regPath, bak)
  console.log(`已备份注册表：${path.basename(bak)}`)
}

// 2) 解绑
for (const c of before) {
  if (c.sessionId) lib.release(c.id)
}

// 3) 删除每张卡的记忆目录
let removed = 0
let failed = 0
for (const { card, dir } of sizes) {
  if (!fs.existsSync(dir)) continue
  try {
    fs.rmSync(dir, { recursive: true, force: true })
    removed += 1
  } catch (error) {
    failed += 1
    console.log(`  ⚠ ${card.name} 的记忆目录删不掉（${error.code ?? error.message}）——DSH 可能还开着这个会话`)
  }
}
console.log(`已删除记忆目录 ${removed} 个${failed ? `，失败 ${failed} 个` : ''}`)

// 4) 重新同步模式声明
if (noSync) {
  console.log('--no-sync：跳过模式声明同步')
} else {
  const free = lib.freeCards().map((c) => {
    let oneLine = ''
    try {
      oneLine = lib.parse(c.id).oneLine ?? ''
    } catch {
      oneLine = ''
    }
    return { id: c.id, name: c.name, oneLine }
  })
  const r = syncPresetBlock({ patchPath, cards: free })
  console.log(`模式声明已同步：${free.length} 个模式，文件${r.changed ? '有变化（HMR 会热重载）' : '无变化'}`)
}

const after = lib.stats()
console.log('')
console.log(`恢复后：共 ${after.total} 张 / 已绑定 ${after.bound} / 可用 ${after.free}`)
console.log(`卡片：${after.names.join('、')}`)
