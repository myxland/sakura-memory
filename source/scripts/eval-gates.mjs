#!/usr/bin/env node
/**
 * 发布门（§14.4）：安全门 / 正确性门 / 体验门，三态 `pass / fail / blocked`，**没有 skip**。
 *
 * 诚实原则（关键）：
 * - 能测的就真测（延迟、注入开销、安全套件结果）；
 * - **测不了的标 `blocked`，不编基线、不放行**：
 *   `evidence-recall@5`、生命周期过滤损失、编造率、跨会话一致性等需要 714 题集基线，
 *   我们目前没有 → 一律 `blocked:no-baseline`。
 * - P0 阶段：乙组按 §14.4 记「未采集（P1 起生效）」，不阻塞；甲组必须全过。
 * - P1 阶段：任何一个 `blocked` 都阻塞发布（退出码 1）。
 *
 * 用法：
 *   node scripts/eval-gates.mjs [--stage P0|P1] [--json]
 * 退出码：0 = 通过；1 = 有 fail（或 P1 下有 blocked）。
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMind } from '../lib/api.js'
import { BUDGET } from '../lib/constants.js'
import { applyDrift } from '../lib/persona/drift.js'
import { resolvePerson } from '../lib/self/persons.js'
import { resolveSubject, makeRelation, applyRelationEvent } from '../lib/cards/relations.js'
import { createRoom, postMessage, viewForUser, getRoom } from '../lib/world/rooms.js'
import { layout } from '../lib/sys/paths.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const argv = process.argv.slice(2)
const stageArg = argv.includes('--stage') ? argv[argv.indexOf('--stage') + 1] : 'P0'
const stage = String(stageArg).toUpperCase() === 'P1' ? 'P1' : 'P0'
const json = argv.includes('--json')

const rows = []
const add = (group, id, name, status, detail, extra = {}) => rows.push({ group, id, name, status, detail: String(detail ?? ''), ...extra })

// ── 甲组：安全与数据正确性（证据 = §16.5 L2 套件）──────────
let l2 = { ok: false, detail: '未运行' }
try {
  const out = execFileSync(process.execPath, ['test/accept/run.mjs', '--tier', 'L2'], { cwd: repo, encoding: 'utf8', timeout: 120_000 })
  const line = (out.match(/合计 \d+ 项：pass \d+ \/ fail \d+/) ?? [''])[0]
  l2 = { ok: /fail 0/.test(line), detail: line || out.trim().split('\n').pop() }
} catch (error) {
  l2 = { ok: false, detail: `L2 套件失败：${String(error.message).slice(0, 80)}` }
}
const safetyStatus = l2.ok ? 'pass' : 'fail'
for (const [id, name] of [
  ['S-1', '数据丢失率 = 0'],
  ['S-2', '未授权召回 = 0'],
  ['S-3', '未授权外发 = 0'],
  ['S-4', '删除后重现 = 0'],
  ['S-5', '备份恢复成功率 = 100%'],
]) {
  add('甲组', id, name, safetyStatus, `证据：§16.5 L2（${l2.detail}）`, { evidence: 'suite:L2' })
}

// ── 乙组：可测的实测 ────────────────────────────────────────
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gates-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
try {
  mind.memory.remember({ text: '发布门探针用的记忆：门禁测试与延迟测量', gist: '发布门探针', salience: 0.9, sensitivity: 'normal' })

  // 注入固定开销：一次真实装配的 prefix + tail 长度
  let overhead = null
  try {
    const turn = mind.turn.begin({ text: '今天怎么样' })
    const ctx = turn.data?.context ?? {}
    overhead = String(ctx.prefix ?? '').length + String(ctx.tail ?? '').length
  } catch (error) {
    overhead = null
  }
  add(
    '乙组',
    'M-1',
    `注入固定开销 ≤ ${BUDGET.sendTotal} 字符`,
    overhead !== null && overhead <= BUDGET.sendTotal ? 'pass' : overhead === null ? 'blocked' : 'fail',
    overhead === null ? 'blocked: 装配失败，无法测量' : `实测 ${overhead} 字符（上限 ${BUDGET.sendTotal}）`,
  )

  // 延迟：20 次重采样取 p95
  const p95 = (arr) => {
    const s = [...arr].sort((a, b) => a - b)
    return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]
  }
  const build = []
  const retrieve = []
  for (let i = 0; i < 20; i += 1) {
    const t0 = performance.now()
    try {
      mind.turn.begin({ text: `延迟测量第 ${i} 次` })
    } catch {
      /* 单次失败不计入 */
    }
    build.push(performance.now() - t0)
    const t1 = performance.now()
    try {
      mind.memory.recall({ query: '发布门探针', k: 5 })
    } catch {
      /* 同上 */
    }
    retrieve.push(performance.now() - t1)
  }
  const buildP95 = p95(build)
  const retrieveP95 = p95(retrieve)
  add('乙组', 'M-2', '装配 p95 ≤ 50ms', buildP95 <= 50 ? 'pass' : 'fail', `实测 p95 ${buildP95.toFixed(1)}ms（20 次）`)
  add('乙组', 'M-3', '召回 p95 ≤ 40ms', retrieveP95 <= 40 ? 'pass' : 'fail', `实测 p95 ${retrieveP95.toFixed(1)}ms（20 次）`)
} finally {
  try {
    mind.close?.()
  } catch {
    /* ignore */
  }
  fs.rmSync(root, { recursive: true, force: true })
}

﻿  // ── 丙组：成长 / 人物 / 关系 / 房间（P1–P5 新增，可真测）──
  let gmind = null
  try {
    const T0 = Date.parse('2026-11-18T12:00:00+08:00')
    const gdir = path.join(root, 'gates-g')
    gmind = createMind({ dataDir: path.join(gdir, 'd'), keystore: path.join(gdir, 'k'), tz: 'Asia/Hong_Kong' })

    const over = applyDrift(gmind.db, { eventsFile: layout(path.join(gdir, 'd')).events, dim: 'warmth', delta: 99, nowMs: T0 })
    add('丙组', 'G-1', '漂移单次超限被拒', over.ok === false ? 'pass' : 'fail', over.ok === false ? '拒绝（预算/弧线）' : '未被拒绝')

    const pa = resolvePerson(gmind.db, '发布门甲', { create: true, nowMs: T0 })
    const pb = resolvePerson(gmind.db, '发布门乙', { create: true, nowMs: T0 })
    if (pa.ok && pb.ok) {
      gmind.memory.remember({ text: '发布门甲喜欢安静', gist: '甲 安静', salience: 0.9, sensitivity: 'normal', person: '发布门甲', nowMs: T0 })
      gmind.memory.remember({ text: '发布门乙喜欢热闹', gist: '乙 热闹', salience: 0.9, sensitivity: 'normal', person: '发布门乙', nowMs: T0 })
      const rec = gmind.memory.recall({ query: '喜欢', k: 5, personId: pa.id, nowMs: T0 + 1000 })
      const hits = rec.data?.hits ?? []
      const ok = hits.length >= 1 && hits.every((h) => String(h.gist ?? '').includes('甲'))
      add('丙组', 'G-2', '按人召回只出该人的记忆', ok ? 'pass' : 'fail', '命中 ' + hits.length + ' 条')
    } else {
      add('丙组', 'G-2', '按人召回只出该人的记忆', 'fail', '建档失败')
    }

    const owner = resolveSubject(gmind.db, { subject_kind: 'owner', subject_ref: 'x' })
    const rel = makeRelation({ kind: 'friend', strength: 0.79, volatility: 0.05, ceiling_strength: 0.8 }, owner)
    const ev = applyRelationEvent(rel, { delta: 0.5, nowMs: T0 })
    const relOk = ev.ok && Math.abs(Number(ev.relation.strength) - 0.8) < 1e-9
    add('丙组', 'G-3', '关系单次波动 + 上限', relOk ? 'pass' : 'fail', relOk ? '0.79 → 0.80（封顶）' : JSON.stringify(ev))

    const roomDir = path.join(root, 'rooms')
    const made = createRoom(roomDir, { name: '发布门房间', participants: ['card_a', 'card_b'], nowMs: T0 })
    postMessage(roomDir, { roomId: made.room.id, sender: { kind: 'card', id: 'card_a' }, text: '私密原文', visibility: 'private_between', to: ['card_b'], nowMs: T0 })
    const view = viewForUser(getRoom(roomDir, made.room.id))
    const raw = getRoom(roomDir, made.room.id).messages[0]
    const roomOk = view.messages[0].text === '***' && raw.text === '私密原文'
    add('丙组', 'G-4', '房间私密消息对用户遮蔽', roomOk ? 'pass' : 'fail', roomOk ? '视图 *** / 原文保留' : '遮蔽失败')
  } catch (error) {
    add('丙组', 'G-?', '新增能力检查', 'fail', String(error.message).slice(0, 100))
  } finally {
    try {
      gmind?.close?.()
    } catch {
      /* ignore */
    }
  }

// ── 乙组：没有基线的指标一律 blocked（不编数）────────────
for (const [id, name] of [
  ['B-1', 'evidence-recall@5（需 714 题集基线）'],
  ['B-2', 'lifecycle-filter-loss@5（需独立对照实验）'],
  ['B-3', 'fabrication_rate ≤2%（需标注样本）'],
  ['B-4', 'cross_session_consistency ≥85%（需基线）'],
  ['B-5', 'decay_robustness（需三项对照）'],
  ['B-6', 'compaction_recall（需压缩 3 次对照）'],
  ['B-7', 'self_flip_rate（需改口标注）'],
]) {
  add('乙组', id, name, 'blocked', 'blocked:no-baseline（尚未采集基线；不得伪造数值）')
}

// ── 汇总 ───────────────────────────────────────────────────
const counts = { pass: 0, fail: 0, blocked: 0 }
for (const r of rows) counts[r.status] += 1
const blockedBlocks = stage === 'P1' && counts.blocked > 0
const exitCode = counts.fail > 0 || blockedBlocks ? 1 : 0

if (json) {
  console.log(JSON.stringify({ stage, counts, exitCode, rows }, null, 2))
} else {
  console.log(`# 发布门（§14.4）— 阶段 ${stage}`)
  console.log('')
  console.log('| 组 | 项 | 指标 | 结果 | 说明 |')
  console.log('|---|---|---|---|---|')
  for (const r of rows) {
    const mark = r.status === 'pass' ? '✅ pass' : r.status === 'fail' ? '❌ fail' : '⏸ blocked'
    console.log(`| ${r.group} | ${r.id} | ${r.name} | ${mark} | ${r.detail.replace(/\|/g, '\\|').slice(0, 110)} |`)
  }
  console.log('')
  console.log(`合计：pass ${counts.pass} / fail ${counts.fail} / blocked ${counts.blocked}`)
  console.log(
    stage === 'P1'
      ? blockedBlocks
        ? '结论：P1 阶段存在 blocked → **阻断发布**（§14.4）'
        : '结论：P1 阶段全部有结论，可发布'
      : counts.fail === 0
        ? '结论：P0 阶段甲组全过；乙组按 §14.4 记「未采集（P1 起生效）」，不阻塞'
        : '结论：甲组有 fail → **阻断发布**',
  )
}
process.exit(exitCode)
