#!/usr/bin/env node
/**
 * 卡编辑的「定向补丁」验收（CP 系列）。
 *
 * 背景（真实故障）：用户改「怎么称呼」失败。根因是编辑走 `buildCardMarkdown` **整体重建**，
 * 而表单只带得动部分字段——于是卡里表达不了的内容（全名/昵称/外形/穿着/体态/语气词/口头习惯/关系表）
 * 被整段冲掉（实测 526 字 → 228 字，「称呼你」也丢了）。
 *
 * 现在改为 `patchCardMarkdown`：只改 patch 里给出的那几项，**其余行逐字保留**。
 *
 * 用法：node test/accept/card-patch.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { patchCardMarkdown } from '../../lib/cards/markdown.js'
import { sampleCardMarkdown, makeSeedCards } from './fixtures/seed-cards.mjs'
import * as plugin from '../../lib/index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const seed = sampleCardMarkdown('小樱')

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

/** 逐行比较，返回变化的行号 */
function diffLines(a, b) {
  const al = a.replace(/\r\n/g, '\n').split('\n')
  const bl = b.replace(/\r\n/g, '\n').split('\n')
  const changed = []
  for (let i = 0; i < Math.max(al.length, bl.length); i += 1) {
    if (al[i] !== bl[i]) changed.push(i + 1)
  }
  return { changed, al, bl }
}

await check('CP-1', '只改「称呼你」：仅 1 行动，其余逐字保留', async () => {
  const after = patchCardMarkdown(seed, { form: '小俊（测试）' })
  const { changed, bl } = diffLines(seed, after)
  eq(changed.length, 1, `应只改 1 行，实际改了 ${changed.length} 行：${changed.join(',')}`)
  const line = bl[changed[0] - 1]
  assert(line.includes('称呼你') && line.includes('小俊（测试）'), `改的应是称呼你行：${line}`)
  return `改动 ${changed.length} 行（第 ${changed[0]} 行）`
})

await check('CP-2', '一句话 / 六维 / 规则 都能改，且互不破坏', async () => {
  const after = patchCardMarkdown(seed, {
    oneLine: '新的性格一句话',
    traits: { warmth: 88, verbosity: 40 },
    rules: ['规则甲', '规则乙'],
  })
  assert(after.includes('**一句话**：新的性格一句话'), '一句话应更新')
  assert(after.includes('| 温度 warmth | **0.88** |'), '温度应更新为 0.88')
  assert(after.includes('| 话量 verbosity | **0.4** |'), '话量应更新为 0.4')
  assert(after.includes('1. 规则甲') && after.includes('2. 规则乙'), '规则应替换')
  assert(!after.includes('对朋友的事记得比自己的事清楚'), '旧规则应被替换掉')
  // 其它内容仍在
  for (const keep of ['全名', '外形', '穿着', '口头习惯', '例句', '关系']) {
    assert(after.includes(keep), `不应丢掉「${keep}」`)
  }
  return '一句话/六维/规则已改；身份表、口头习惯、关系表仍在'
})

await check('CP-3', '不提供任何字段 → 原样返回（逐字节）', async () => {
  const after = patchCardMarkdown(seed, {})
  eq(after, seed, '内容不应变化')
  return '空补丁 = 原文'
})

await check('CP-4', '改名字：标题与身份卡「名字」行同步', async () => {
  const after = patchCardMarkdown(seed, { name: '小樱二' })
  const first = after.replace(/\r\n/g, '\n').split('\n')[0]
  assert(/^# 小樱二 · 人物卡/.test(first), `标题应更新：${first}`)
  assert(after.includes('| 名字 | 小樱二 |'), '身份卡的「名字」行应更新')
  assert(!after.includes('| 名字 | 小樱 |'), '旧名字行不应残留')
  return `标题=${first.slice(0, 24)}`
})

await check('CP-5', '未知字段被忽略，不破坏原文', async () => {
  const after = patchCardMarkdown(seed, { 不存在的字段: 'x', whatever: 1 })
  eq(after, seed, '未知字段不应改动任何内容')
  return '未知字段被忽略'
})

await check('CP-6', '端到端：通过 update 路由只改称呼，其它字段不丢', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cp6-'))
  const routes = new Map()
  const ctx = {
    get: (n) => (n === 'connection' ? { fetch: { register: (d) => { routes.set(d.path, d); return () => {} } } } : undefined),
    on: () => () => {},
    effect: () => () => {},
    set: () => {},
  }
  const seedDir = makeSeedCards(path.join(root, 'seed-cards'))
  const applied = await plugin.apply(ctx, {
    dataDir: path.join(root, 'd'),
    keystore: path.join(root, 'k'),
    cards: { seedDir, profilePatch: path.join(root, 'patch.yml') },
  })
  const req = (o) => ({ json: async () => o })
  const call = async (op, extra = {}) => (await routes.get('/api/dsh-mind/cards').fetch(req({ op, ...extra }))).json()

  const list = await call('list')
  const target = list.cards.find((c) => c.name === '小樱')
  assert(target, '应找到小樱')
  const before = await call('get', { id: target.id })
  const beforeChars = list.cards.find((c) => c.id === target.id).chars

  // 完全按客户端 submit() 的拼法（含 snake_case 的 one_line）
  const up = await call('update', {
    id: target.id,
    spec: {
      name: before.card.name,
      one_line: before.card.oneLine,
      form: '小俊（测试）',
      traits: before.card.traits,
      rules: before.card.rules,
      voice: { banned: [] },
    },
  })
  assert(up.ok, `update 应成功：${JSON.stringify(up).slice(0, 160)}`)

  const after = await call('get', { id: target.id })
  eq(after.card.voice.address, '小俊（测试）', '称呼应更新')
  eq(after.card.oneLine, before.card.oneLine, '一句话不应被冲掉')
  eq((after.card.rules ?? []).length, (before.card.rules ?? []).length, '规则条数不应变化')
  const afterChars = (await call('list')).cards.find((c) => c.id === target.id).chars
  const drop = (beforeChars - afterChars) / beforeChars
  assert(drop < 0.05, `字数不应大幅缩水：${beforeChars} → ${afterChars}`)

  applied.mind?.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return `称呼已改；一句话/规则保留；字数 ${beforeChars} → ${afterChars}（缩水 ${(drop * 100).toFixed(1)}%）`
})

await check('CP-7', '任何补丁都不会让卡缩水超过 40%（护栏成立）', async () => {
  const cases = [
    { form: '' },
    { oneLine: '' },
    { rules: [] },
    { banned: ['嘛', '啦'] },
    { name: '樱' },
    { traits: { warmth: 0, rationality: 100 } },
    { oneLine: 'x', rules: ['一'], traits: { warmth: 50 }, banned: [] },
  ]
  const bytes = (s) => Buffer.byteLength(s, 'utf8')
  const base = bytes(seed)
  for (const patch of cases) {
    const out = patchCardMarkdown(seed, patch)
    const ratio = bytes(out) / base
    assert(ratio >= 0.6, `补丁 ${JSON.stringify(patch)} 让卡缩水到 ${(ratio * 100).toFixed(0)}%（应 ≥60%）`)
  }
  return `7 种补丁，最小保留比例 ${Math.min(...cases.map((x) => bytes(patchCardMarkdown(seed, x)) / base * 100)).toFixed(0)}%`
})

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 卡编辑（定向补丁）验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
process.exit(summary.fail > 0 ? 1 : 0)
