#!/usr/bin/env node
/** 发帖节流与多吧轮换（THROTTLE/FORUMS）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { canPost, notePost, throttleState } from '../../lib/world/throttle.js'
import { readOutingSettings, writeOutingSettings, nextForum } from '../../lib/world/outing.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('THROTTLE-1', '两次至少 60 秒，一天最多 5 次', async () => {
  const e = env()
  assert(canPost(e.db, { nowMs: T0 }).ok, '第一次')
  notePost(e.db, { ok: true, nowMs: T0 })
  eq(canPost(e.db, { nowMs: T0 + 1000 }).reason, 'too_soon', '太快')
  assert(canPost(e.db, { nowMs: T0 + 61_000 }).ok, '隔 61 秒可以')
  for (let i = 0; i < 4; i += 1) notePost(e.db, { ok: true, nowMs: T0 + 61_000 + i * 61_000 })
  eq(canPost(e.db, { nowMs: T0 + 10 * 3600_000 }).reason, 'daily_limit', '一天 5 次')
  e.cleanup()
  return '节流'
})

await check('THROTTLE-2', '失败指数退避，成功后清零', async () => {
  const e = env()
  notePost(e.db, { ok: false, nowMs: T0 })
  const r = canPost(e.db, { nowMs: T0 + 1000 })
  eq(r.reason, 'backoff', '退避：' + JSON.stringify(r))
  notePost(e.db, { ok: true, nowMs: T0 + 10 * 60_000 })
  eq(throttleState(e.db, { nowMs: T0 + 10 * 60_000 }).failures, 0, '成功清零')
  e.cleanup()
  return '退避'
})

await check('FORUMS-1', '多吧保存与轮换', async () => {
  const e = env()
  writeOutingSettings(e.db, { forums: ['大肥鱼吧', '读书吧', '植物吧'] })
  const s = readOutingSettings(e.db)
  eq(s.forums.length, 3, '保存三个')
  const a = nextForum(e.db, s)
  const b = nextForum(e.db, s)
  const c = nextForum(e.db, s)
  assert(a && b && c && a !== b, '轮换：' + [a, b, c].join(','))
  eq(nextForum(e.db, { forums: [] }), '大肥鱼吧', '无列表回落主吧')
  e.cleanup()
  return '轮换'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 节流/多吧（THROTTLE/FORUMS）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
