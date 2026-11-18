#!/usr/bin/env node
/**
 * 乙组**代理**指标 harness（D-046 / §14.1）。
 *
 * 定位（必须准确理解）：
 * - 这里输出的是 **proxy（代理指标）**，用自造的小样本与结构检查近似乙组指标；
 * - **不是**文档要求的 714 题集 / 标注样本基线；
 * - **不作发布门**：它只用于抓回归（数值明显退化时人来看），不参与 pass/fail 判定；
 * - **不伪造**：每个指标都标 \`baseline: 'none'\` 与 \`kind: 'proxy'\`，不冒充正式数值。
 *
 * 用法：node scripts/proxy-metrics.mjs [--json]
 * 退出码：0 = harness 正常跑完（指标好坏不影响退出码）；1 = harness 自身出错。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../lib/api.js'

const json = process.argv.includes('--json')
const T0 = Date.parse('2026-11-18T12:00:00+08:00')
const DAY = 86_400_000

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proxy-'))
const metrics = []
const add = (id, name, value, unit, note) =>
  metrics.push({ id, kind: 'proxy', name, value: Number(value), unit, baseline: 'none', note })

const recallAt5 = (mind, queries) => {
  let hit = 0
  for (const q of queries) {
    const r = mind.memory.recall({ query: q.token, k: 5, nowMs: q.nowMs ?? T0 })
    const hits = r.data?.hits ?? []
    if (hits.some((h) => h.id === q.id)) hit += 1
  }
  return queries.length === 0 ? 0 : hit / queries.length
}

function seed(mind, n, { type = 'semantic', prefix = 'proxyfact' } = {}) {
  const made = []
  for (let i = 0; i < n; i += 1) {
    const token = `${prefix}${String(i).padStart(2, '0')}`
    const r = mind.memory.remember({
      text: `代理指标样本 ${i}：标记 ${token}。这是一条用于回归测量的合成记忆。`,
      gist: `样本 ${token}`,
      type,
      salience: 0.9,
      sensitivity: 'normal',
      nowMs: T0,
    })
    made.push({ id: r.data?.id ?? r.data?.memoryId ?? null, token })
  }
  return made
}

let mind = null
try {
  const dataDir = path.join(root, 'd')
  const keystore = path.join(root, 'k')
  mind = createMind({ dataDir, keystore, tz: 'Asia/Hong_Kong' })

  // 1) evidence-recall@5（代理）：自造 60 条，20 个查询
  const facts = seed(mind, 60)
  // 固定选 20 条（步长 3），避免随机不可复现
  const queries = []
  for (let i = 0; i < 60; i += 3) queries.push({ id: facts[i].id, token: facts[i].token })
  const recall5 = recallAt5(mind, queries)
  add('P-1', 'evidence-recall@5', recall5, 'ratio', 'proxy:self-generated（60 条合成事实 / 20 查询；非 714 题集）')

  // 2) 命中项可核对率（proxy：只查 content_hash 是否存在；**不能**代表编造率）
  const hitRows = []
  for (const q of queries) {
    const r = mind.memory.recall({ query: q.token, k: 5, nowMs: T0 })
    for (const h of r.data?.hits ?? []) hitRows.push(h.id)
  }
  const uniq = [...new Set(hitRows)]
  const traceable = uniq.filter((id) => {
    const row = mind.db.prepare('SELECT content_hash FROM memories WHERE id = ?').get(id)
    return Boolean(row?.content_hash)
  }).length
  add('P-2', '命中项可核对率（proxy，替代 fabrication_rate）', uniq.length ? traceable / uniq.length : 0, 'ratio', 'proxy:只看命中项是否带 content_hash；**不是**编造率（编造需要标注样本判断）')

  // 3) 生命周期过滤（代理）：撤回一条后召回为 0，且不影响其它
  const victim = facts[1]
  const withdraw = mind.memory.withdraw({ id: victim.id })
  const victimHits = mind.memory.recall({ query: victim.token, k: 5, nowMs: T0 }).data?.hits ?? []
  const otherHits = mind.memory.recall({ query: facts[4].token, k: 5, nowMs: T0 }).data?.hits ?? []
  add('P-3', '生命周期过滤损失（proxy）', victimHits.length === 0 && otherHits.length > 0 ? 0 : 1, 'ratio', 'proxy:撤回后该条为 0 命中，未牵连其它；1 表示有损失')

  // 4) 重启后仍可召回（代理 cross_session_consistency）
  mind.close?.()
  mind = createMind({ dataDir, keystore, tz: 'Asia/Hong_Kong' })
  const afterReopen = mind.memory.recall({ query: facts[7].token, k: 5, nowMs: T0 }).data?.hits ?? []
  add('P-4', '重启后可召回（proxy of cross_session_consistency）', afterReopen.length > 0 ? 1 : 0, 'ratio', 'proxy:重开同一数据目录后仍命中；不是「换模型/换会话」一致性')

  // 5) 会淡三档仍召回（代理 decay_robustness）
  const decayMind = createMind({ dataDir: path.join(root, 'd2'), keystore, tz: 'Asia/Hong_Kong' })
  const dFact = seed(decayMind, 1, { type: 'episodic', prefix: 'decayfact' })[0]
  const ages = [10, 60, 120]
  const recalled = ages.filter((days) => {
    const hits = decayMind.memory.recall({ query: dFact.token, k: 3, nowMs: T0 + days * DAY }).data?.hits ?? []
    return hits.some((h) => h.id === dFact.id)
  }).length
  add('P-5', '三档年龄仍召回（proxy of decay_robustness）', recalled / ages.length, 'ratio', 'proxy:10/60/120 天各查一次；只测「不消失」')
  decayMind.close?.()

  // 6) 压缩三次后仍召回（代理 compaction_recall）
  const cMind = createMind({ dataDir: path.join(root, 'd3'), keystore, tz: 'Asia/Hong_Kong' })
  const cFact = seed(cMind, 3, { prefix: 'compfact' })[0]
  for (let i = 0; i < 3; i += 1) cMind.memory.consolidate({ kind: 'micro', nowMs: T0 })
  const cHits = cMind.memory.recall({ query: cFact.token, k: 5, nowMs: T0 }).data?.hits ?? []
  add('P-6', '压缩三次后仍召回（proxy of compaction_recall）', cHits.length > 0 ? 1 : 0, 'ratio', 'proxy:micro 压缩 3 次后抽查 1 条')
  cMind.close?.()

  // 7) 改口比例（代理，只统计不判断）
  const revise = mind.db.prepare("SELECT COUNT(*) AS c FROM memory_events WHERE kind = 'revise'").get()?.c ?? 0
  const total = mind.db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0
  add('P-7', '改口事件占比（proxy，仅供参考）', total ? Number(revise) / Number(total) : 0, 'ratio', 'proxy:只是 revise/memories 比值，**不是** self_flip_rate 的判断')
} catch (error) {
  console.error(`harness 失败：${error.message}`)
  try {
    mind?.close?.()
  } catch {
    /* ignore */
  }
  try {
    fs.rmSync(root, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
  process.exit(1)
}

try {
  mind?.close?.()
} catch {
  /* ignore */
}
try {
  fs.rmSync(root, { recursive: true, force: true })
} catch {
  /* ignore */
}

if (json) {
  console.log(JSON.stringify({ label: 'proxy', baseline: 'none', generatedAt: new Date().toISOString(), metrics }, null, 2))
} else {
  console.log('# 乙组代理指标（proxy · 不作发布门 · 无基线）')
  console.log('')
  console.log('| 项 | 指标 | 值 | 说明 |')
  console.log('|---|---|---|---|')
  for (const m of metrics) {
    const val = m.unit === 'ratio' ? `${(m.value * 100).toFixed(1)}%` : String(m.value)
    console.log(`| ${m.id} | ${m.name} | ${val} | ${m.note} |`)
  }
  console.log('')
  console.log('说明：以上全部是 proxy，用自造小样本近似；**不是** 714 题集基线，**不参与**发布门判定。')
}
process.exit(0)
