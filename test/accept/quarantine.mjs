#!/usr/bin/env node
/** 隔离区审核（QUAR）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { listQuarantine, approveQuarantine, rejectQuarantine } from '../../lib/sem/quarantine.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quar-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}
function seed(db, id, text) {
  db.prepare('INSERT INTO quarantine(id, at, reason, payload, status) VALUES(?,?,?,?,?)').run(
    id, new Date(T0).toISOString(), 'salience_below_gate(0.100)',
    JSON.stringify({ text, gist: text, type: 'semantic', origin: 'heard' }), 'pending',
  )
}

await check('QUAR-1', '隔离项带正文，可列出', async () => {
  const e = env()
  seed(e.db, 'q1', '今天路过一家店')
  const items = listQuarantine(e.db)
  assert(items.length === 1, '应列出')
  assert(items[0].payload?.text?.includes('路过'), 'payload 带正文：' + JSON.stringify(items[0].payload))
  e.cleanup()
  return '隔离可看'
})

await check('QUAR-2', '放行 → 写入长期；忽略 → 不写', async () => {
  const e = env()
  seed(e.db, 'q2', '他提过喜欢雨天')
  const ap = approveQuarantine(e.db, 'q2', { nowMs: T0 })
  assert(ap.ok && ap.promoted, '放行：' + JSON.stringify(ap))
  const row = e.db.prepare('SELECT gist, review FROM memories WHERE id = ?').get(ap.id)
  assert(row && String(row.gist).includes('雨天'), '入库内容')
  seed(e.db, 'q3', '另一条无关的')
  const rj = rejectQuarantine(e.db, 'q3')
  assert(rj.ok, '忽略')
  eq(listQuarantine(e.db).length, 0, '待审清空')
  e.cleanup()
  return '放行/忽略'
})

await check('QUAR-3', '已决策的不能重复放行', async () => {
  const e = env()
  seed(e.db, 'q4', '重复决策')
  approveQuarantine(e.db, 'q4')
  const again = approveQuarantine(e.db, 'q4')
  eq(again.reason, 'already_decided', '不能重复')
  e.cleanup()
  return '幂等'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 隔离区审核（QUAR）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
