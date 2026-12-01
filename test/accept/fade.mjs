#!/usr/bin/env node
/**
 * 「会淡」降档验收（FD 系列，D-044）。
 *
 * §1.2 判据 2：细节随时间降档（detail → gist → 模糊），但**不消失**。
 * 本实现的降档只改**呈现**，不改数据：
 *   - ≤1 个半衰期：detail（给完整细节）
 *   - 1–3 个半衰期：gist（只给摘要）
 *   - >3 个半衰期：hazy（只给「有这么回事」，仍可召回）
 *   - pinned：不降档
 *
 * 用法：node test/accept/fade.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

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

const T0 = Date.parse('2026-11-18T12:00:00+08:00')
const DAY = 86400e3
const TEXT = '这周三次在图书室碰到同一个人，她借的都是同一本诗集，封面是深绿色的'
const GIST = '图书室诗集'

function freshEnv(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `fd-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  mind.memory.remember({
    text: TEXT,
    gist: GIST,
    type: 'episodic', // 半衰期 31 天
    salience: 0.9,
    sensitivity: 'normal',
    nowMs: T0,
  })
  return {
    root,
    mind,
    query: (days) => mind.memory.recall({ query: '图书室 诗集', k: 3, nowMs: T0 + days * DAY }),
    cleanup() {
      try {
        mind.close?.()
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

await check('FD-1', '新鲜（≤1 个半衰期）→ detail，注入完整细节', async () => {
  const env = freshEnv('1')
  const r = env.query(10)
  const hit = (r.data.hits ?? [])[0]
  assert(hit, '应命中')
  eq(hit.fade.tier, 'detail', '档位应是 detail')
  assert(hit.detail.includes('深绿色'), '命中项应带完整细节')
  assert(r.data.injected.includes('深绿色'), `注入应含细节：${r.data.injected}`)
  env.cleanup()
  return `tier=detail，halflives=${hit.fade.halflives}，注入含细节`
})

await check('FD-2', '中龄（1–3 个半衰期）→ gist，只给摘要', async () => {
  const env = freshEnv('2')
  const r = env.query(60)
  const hit = (r.data.hits ?? [])[0]
  assert(hit, '应命中')
  eq(hit.fade.tier, 'gist', '档位应是 gist')
  eq(r.data.injected.includes('深绿色'), false, '不应再注入细节')
  assert(r.data.injected.includes(GIST), `注入应是摘要：${r.data.injected}`)
  env.cleanup()
  return `tier=gist，halflives=${hit.fade.halflives}`
})

await check('FD-3', '很老（>3 个半衰期）→ hazy，只给模糊提示，但仍然召回', async () => {
  const env = freshEnv('3')
  const r = env.query(120)
  const hits = r.data.hits ?? []
  eq(hits.length, 1, '仍然要召回（不消失）')
  eq(hits[0].fade.tier, 'hazy', '档位应是 hazy')
  assert(r.data.injected.includes('记得有这么回事'), `注入应是模糊提示：${r.data.injected}`)
  eq(r.data.injected.includes('深绿色'), false, '不应出现细节')
  env.cleanup()
  return `tier=hazy，halflives=${hits[0].fade.halflives}，仍召回 1 条`
})

await check('FD-4', 'pinned 记忆不降档', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-4-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  mind.memory.remember({ text: TEXT, gist: GIST, type: 'episodic', salience: 0.9, sensitivity: 'normal', pinned: true, nowMs: T0 })
  const r = mind.memory.recall({ query: '图书室 诗集', k: 3, nowMs: T0 + 365 * DAY })
  const hit = (r.data.hits ?? [])[0]
  assert(hit, '应命中')
  eq(hit.fade.tier, 'detail', 'pinned 应保持 detail')
  assert(r.data.injected.includes('深绿色'), 'pinned 应仍给细节')
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return 'pinned 一年后仍是 detail'
})

await check('FD-5', '三档都不改变命中数（只改呈现）', async () => {
  const env = freshEnv('5')
  const counts = [10, 60, 120].map((d) => (env.query(d).data.hits ?? []).length)
  eq(counts[0], counts[1], 'detail 与 gist 档命中数应相同')
  eq(counts[1], counts[2], 'gist 与 hazy 档命中数应相同')
  env.cleanup()
  return `命中数恒为 ${counts.join('/')}`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 「会淡」降档验收（D-044）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
