#!/usr/bin/env node
/** 记忆编辑/合并、隔离批量（MEM-EDIT/QUAR）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { editMemory, mergeMemories } from '../../lib/sem/edit.js'
import { decideAllQuarantine, listQuarantine } from '../../lib/sem/quarantine.js'
import { auditEncryption } from '../../lib/sem/audit.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'medit-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}
function seed(db, id, gist) {
  db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id, 'owner', 'user', 'episodic', gist, 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
}

await check('MEM-EDIT-1', '编辑摘要/重要度；不存在拒绝', async () => {
  const e = env()
  seed(e.db, 'm1', '旧摘要')
  const r = editMemory(e.db, { id: 'm1', gist: '新摘要', importance: 0.9 })
  assert(r.ok, '编辑')
  const row = e.db.prepare('SELECT gist, importance FROM memories WHERE id = ?').get('m1')
  eq(row.gist, '新摘要', '摘要')
  eq(row.importance, 0.9, '重要度')
  eq(editMemory(e.db, { id: 'nope', gist: 'x' }).reason, 'not_found', '不存在')
  e.cleanup()
  return '编辑'
})

await check('MEM-EDIT-2', '合并两条：保留第一条，第二条删除并记链接', async () => {
  const e = env()
  seed(e.db, 'a', '一起去书店')
  seed(e.db, 'b', '书店里聊樱花')
  const r = mergeMemories(e.db, { ids: ['a', 'b'], title: '书店', nowMs: T0 })
  assert(r.ok && r.merged === 2, '合并：' + JSON.stringify(r))
  assert(e.db.prepare('SELECT gist FROM memories WHERE id = ?').get('a').gist.includes('樱花'), '合并摘要')
  eq(e.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get('b').lifecycle, 'deleted', '第二条删除')
  eq(Number(e.db.prepare('SELECT COUNT(*) AS c FROM memory_links WHERE parent_id = ?').get('a').c), 1, '证据链')
  e.cleanup()
  return '合并'
})

await check('QUAR-5', '隔离批量放行', async () => {
  const e = env()
  for (const id of ['q1', 'q2']) {
    e.db.prepare('INSERT INTO quarantine(id, at, reason, payload, status) VALUES(?,?,?,?,?)').run(id, new Date(T0).toISOString(), 'gate', JSON.stringify({ text: '内容' + id, gist: '内容' + id }), 'pending')
  }
  const r = decideAllQuarantine(e.db, { action: 'approve', nowMs: T0 })
  assert(r.ok && r.done === 2, '批量：' + JSON.stringify(r))
  eq(listQuarantine(e.db).length, 0, '清空')
  eq(Number(e.db.prepare('SELECT COUNT(*) AS c FROM memories').get().c), 2, '两条入库')
  e.cleanup()
  return '批量'
})

await check('SEC-ENC-1', '敏感记忆带明文会被审计标出', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, detail, origin, epistemic_status, sensitivity, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run('s1', 'owner', 'user', 'semantic', '敏感事', '明文正文', 'heard', 'observed', 'sensitive', 'active', 'none', new Date(T0).toISOString())
  const r = auditEncryption(e.db)
  assert(r.ok && r.issues.some((x) => x.id === 's1'), '应标出：' + JSON.stringify(r))
  e.cleanup()
  return '审计'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 记忆编辑/合并（MEM-EDIT/QUAR）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
