#!/usr/bin/env node
/** 卡间关系（BOND）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { listBonds, setBond, ensureCanonBonds, bondsForCard, bondBrief, bumpBond } from '../../lib/cards/bonds.js'
import { recordCardSaid, cardSaidBrief } from '../../lib/world/card-memory.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bond-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('BOND-1', '设关系、按卡查、可更新', async () => {
  const e = env()
  const r = setBond(e.db, { a: '小樱', b: '知世', kind: 'ally', strength: 0.9, nowMs: T0 })
  assert(r.ok, '设置：' + JSON.stringify(r))
  eq(listBonds(e.db).length, 1, '一条')
  assert(bondsForCard(e.db, '小樱').length === 1, '按卡查')
  setBond(e.db, { a: '小樱', b: '知世', kind: 'rival', strength: 0.4, nowMs: T0 })
  eq(listBonds(e.db)[0].kind, 'rival', '更新不重复')
  eq(listBonds(e.db).length, 1, '仍一条')
  e.cleanup()
  return '增改查'
})

await check('BOND-2', '原作默认：小樱与知世是同盟', async () => {
  const e = env()
  ensureCanonBonds(e.db, ['小樱', '知世', '小澄'], { nowMs: T0 })
  const b = listBonds(e.db)[0]
  assert(b && b.kind === 'ally', '默认同盟：' + JSON.stringify(b))
  assert(bondBrief(e.db, '知世').includes('同盟'), '简报')
  e.cleanup()
  return '原作默认'
})

await check('BOND-3', '非法关系被拒绝', async () => {
  const e = env()
  eq(setBond(e.db, { a: '小樱', b: '小樱' }).ok, false, '同一张卡')
  eq(setBond(e.db, { a: '小樱', b: '知世', kind: 'enemy' }).ok, false, '非法类型')
  e.cleanup()
  return '校验'
})

await check('CARDMEM-1', '卡记得另一张卡说过的话', async () => {
  const e = env()
  const r = recordCardSaid(e.db, { from: '知世', text: '樱酱今天有点累', nowMs: T0 })
  assert(r.ok, '记录')
  const brief = cardSaidBrief(e.db)
  assert(brief.includes('知世') && brief.includes('有点累'), '注入：' + brief)
  e.cleanup()
  return '卡间记忆'
})

await check('BOND-EVO-1', '互动让关系强度变化', async () => {
  const e = env()
  setBond(e.db, { a: '小樱', b: '知世', kind: 'ally', strength: 0.5, nowMs: T0 })
  bumpBond(e.db, { a: '小樱', b: '知世', delta: 0.2, nowMs: T0 })
  eq(listBonds(e.db)[0].strength, 0.7, '变近')
  bumpBond(e.db, { a: '小樱', b: '知世', delta: -0.5, nowMs: T0 })
  eq(listBonds(e.db)[0].strength, 0.2, '变远')
  e.cleanup()
  return '演化'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 卡间关系（BOND）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
