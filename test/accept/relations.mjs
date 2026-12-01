#!/usr/bin/env node
/**
 * 关系视角验收（RL 系列，P2）。
 *
 * 验证：关系建模、单次波动、上限、类型变更阈值、基线回归、注入行。
 *
 * 用法：node test/accept/relations.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveSubject, makeRelation, applyRelationEvent, maybeFlipKind, regressToBaseline, relationBrief, readRelations, writeRelations } from '../../lib/cards/relations.js'
import { openAndMigrate } from '../../lib/db/db.js'
import { ensureOwner, resolvePerson } from '../../lib/self/persons.js'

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
function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `rl-${label}-`))
  const db = openAndMigrate({ file: path.join(root, 'd', 'mind.db'), dataDir: path.join(root, 'd') })
  ensureOwner(db, { nowMs: T0 })
  return {
    db,
    cleanup() {
      try {
        db.close?.()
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

await check('RL-1', '建模：owner 链接、陌生人 pending、默认值', async () => {
  const e = env('1')
  const owner = resolveSubject(e.db, { subject_kind: 'owner', subject_ref: 'ignored' })
  eq(owner.status, 'linked', 'owner 应 linked')
  const rel = makeRelation({ kind: 'beloved', strength: 1, baseline_kind: 'beloved', baseline_strength: 1 }, owner)
  eq(rel.subject_kind, 'owner', '对象类型')
  eq(rel.visibility, 'private', '默认私有')
  const stranger = resolveSubject(e.db, { subject_kind: 'person', subject_ref: '还没建档的人' })
  eq(stranger.status, 'pending_link', '陌生人应 pending_link')
  e.cleanup()
  return 'owner linked / 陌生人 pending'
})

await check('RL-2', '单次波动受限：volatility=0.05 时 delta 0.5 只动 0.05', async () => {
  const e = env('2')
  const rel = makeRelation({ kind: 'friend', strength: 0.5, volatility: 0.05 }, resolveSubject(e.db, { subject_kind: 'owner', subject_ref: 'x' }))
  const r = applyRelationEvent(rel, { delta: 0.5, nowMs: T0 })
  assert(r.ok, '应成功')
  eq(Number(r.relation.strength.toFixed(2)), 0.55, '只动 0.05')
  eq(r.relation.evidence_count, 1, '证据计数 +1')
  e.cleanup()
  return '0.50 → 0.55'
})

await check('RL-3', '上限：ceiling_strength=0.8 时不会超过', async () => {
  const e = env('3')
  const rel = makeRelation({ kind: 'friend', strength: 0.79, volatility: 0.05, ceiling_strength: 0.8 }, resolveSubject(e.db, { subject_kind: 'owner', subject_ref: 'x' }))
  const r = applyRelationEvent(rel, { delta: 0.5, nowMs: T0 })
  eq(Number(r.relation.strength.toFixed(2)), 0.8, '封顶 0.8')
  e.cleanup()
  return '0.79 → 0.80（封顶）'
})

await check('RL-4', '类型变更：阈值 100；99 次不动、100 次才动；下界不可破', async () => {
  const e = env('4')
  const subject = resolveSubject(e.db, { subject_kind: 'owner', subject_ref: 'x' })
  const a = makeRelation({ kind: 'friend', strength: 0.5 }, subject)
  a.evidence_count = 99
  const no = maybeFlipKind(a, { toKind: 'partner', threshold: 100, nowMs: T0 })
  eq(no.ok, false, '99 次应拒绝')
  eq(no.reason, 'threshold_not_reached', '原因')
  a.evidence_count = 100
  const yes = maybeFlipKind(a, { toKind: 'partner', threshold: 100, nowMs: T0 })
  assert(yes.ok, '100 次应允许')
  eq(yes.relation.kind, 'partner', '类型已变')
  const floor = { ...yes.relation, floor_kind: 'partner' }
  const bad = maybeFlipKind(floor, { toKind: 'rival', threshold: 100, nowMs: T0 })
  eq(bad.ok, false, '跌破下界应拒绝')
  eq(bad.reason, 'floor_kind_violation', '原因')
  e.cleanup()
  return '99 拒 / 100 允 / 下界拒'
})

await check('RL-5', '基线回归：30 天后向 baseline 靠 10%', async () => {
  const e = env('5')
  const rel = makeRelation({ kind: 'friend', strength: 0.9, baseline_kind: 'friend', baseline_strength: 0.5 }, resolveSubject(e.db, { subject_kind: 'owner', subject_ref: 'x' }))
  const after = regressToBaseline(rel, { days: 30, nowMs: T0 })
  eq(Number(after.strength.toFixed(3)), 0.86, '应回到 0.86')
  e.cleanup()
  return '0.90 → 0.86'
})

await check('RL-6', '注入行：≤200 字，待链接的不出现', async () => {
  const e = env('6')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  const owner = resolveSubject(e.db, { subject_kind: 'owner', subject_ref: 'x' })
  const person = resolveSubject(e.db, { subject_kind: 'person', subject_ref: p.id })
  const rels = [makeRelation({ kind: 'beloved', strength: 1 }, owner), makeRelation({ kind: 'partner', strength: 0.9 }, person)]
  const pendingRel = makeRelation({ kind: 'friend', strength: 0.5 }, resolveSubject(e.db, { subject_kind: 'person', subject_ref: '未建档' }))
  const brief = relationBrief([...rels, pendingRel])
  assert(brief.startsWith('你们之间：'), `开头：${brief}`)
  assert(!brief.includes('未建档'), 'pending 不应出现')
  assert([...brief].length <= 200, '长度 ≤200')
  e.cleanup()
  return brief
})

await check('REL-HIST', '关系变化历史落 sidecar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relhist-'))
  const rel = makeRelation({ kind: 'friend', strength: 0.5 }, { subject_kind: 'owner', subject_ref: 'owner', status: 'linked', label: '你' })
  writeRelations(dir, 'c1', [rel], [{ at: T0, subject_ref: 'owner', label: '你', from: 0.5, to: 0.55 }])
  const r = readRelations(dir, 'c1')
  assert(r.history.length === 1 && r.history[0].to === 0.55, JSON.stringify(r.history))
  fs.rmSync(dir, { recursive: true, force: true })
  return '历史'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 关系视角验收（P2）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
