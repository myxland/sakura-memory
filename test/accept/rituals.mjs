#!/usr/bin/env node
/** 仪式与内部梗（RITUAL）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addRitual, listRituals, ritualBrief } from '../../lib/self/rituals.js'
import { addSecret, listSecrets, secretBrief } from '../../lib/self/secrets.js'
import { addCapsule, openCapsule, dueCapsules } from '../../lib/self/capsule.js'
import { listCommands, matchCommand } from '../../lib/self/commands.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rit-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('RITUAL-1', '纪念日当天才提；内部梗平时可用', async () => {
  const e = env()
  addRitual(e.db, { text: '第一次见面', kind: 'anniversary', date: '2026-11-19', nowMs: T0 })
  const brief = ritualBrief(e.db, { nowMs: T0 })
  assert(brief.includes('第一次见面'), '纪念日：' + brief)
  assert(!ritualBrief(e.db, { nowMs: T0 + 86400_000 }).includes('第一次见面'), '隔天不提')
  addRitual(e.db, { text: '「石头坐垫」是你们的梗', kind: 'inside', nowMs: T0 })
  assert(ritualBrief(e.db, { nowMs: T0 + 86400_000 }).includes('石头坐垫'), '内部梗')
  eq(listRituals(e.db).length, 2, '列表')
  e.cleanup()
  return '纪念日/梗'
})

await check('RITUAL-2', '仪式进注入', async () => {
  const e = env()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(new Date())
    addRitual(e.db, { text: '第一次见面', kind: 'anniversary', date: today, nowMs: T0 })
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '今天怎么样' })
  const blob = String(inj.tail) + String(inj.state)
  assert(blob.includes('第一次见面'), '注入：' + blob.slice(0, 200))
  e.cleanup()
  return '注入'
})

await check('SECRET-1', '共同秘密只对这个人提', async () => {
  const e = env()
  addSecret(e.db, { text: '他怕黑，别笑他', withName: '小樱', nowMs: T0 })
  assert(secretBrief(e.db, { withName: '小樱' }).includes('怕黑'), '对小樱提')
  eq(secretBrief(e.db, { withName: '知世' }), '', '对别人不提')
  eq(listSecrets(e.db).length, 1, '列表')
  e.cleanup()
  return '秘密'
})

await check('CAPSULE-1', '时间胶囊：未到时间打不开', async () => {
  const e = env()
  const r = addCapsule(e.db, { text: '明年再读', openAt: new Date(T0 + 86400000).toISOString(), nowMs: T0 })
  assert(r.ok, '写胶囊')
  eq(openCapsule(e.db, { id: r.item.id, nowMs: T0 }).reason, 'not_yet', '未到时间')
  eq(dueCapsules(e.db, { nowMs: T0 }).length, 0, '未到')
  const ok = openCapsule(e.db, { id: r.item.id, nowMs: T0 + 2 * 86400000 })
  assert(ok.ok && ok.text === '明年再读', '到时可读')
  e.cleanup()
  return '胶囊'
})

await check('CMD-1', '快捷指令：抱抱/晚安/在吗', async () => {
  const list = listCommands()
  assert(list.length >= 3 && list.some((x) => x.label === '抱抱'), '列表')
  eq(matchCommand('晚安')?.id, 'night', '匹配')
  eq(matchCommand('不存在的'), null, '不匹配')
  return '指令'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 仪式（RITUAL）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
