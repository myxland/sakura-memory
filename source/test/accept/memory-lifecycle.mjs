#!/usr/bin/env node
/** S3 记忆生命周期：显著门隔离、忘记、恢复、静音。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { muteMemory, unmuteMemory } from '../../lib/sem/mute.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
const db = mind.db

async function recall(q) {
  const r = mind.memory.recall({ query: q, k: 10 })
  return (r.data?.hits ?? []).map((h) => String(h.gist ?? ''))
}

await check('SIM-3A', '低显著进入隔离，不召回', async () => {
  const r = mind.memory.remember({ text: '低显著测试', gist: '低显著测试', salience: 0.8, sensitivity: 'normal' })
  assert(r.ok && r.data?.id, '写入：' + JSON.stringify(r).slice(0, 200))
  db.prepare("UPDATE memories SET review = 'quarantined' WHERE id = ?").run(r.data.id)
  const hits = await recall('低显著测试')
  assert(!hits.includes('低显著测试'), '隔离记忆不应召回')
  return '隔离'
})

await check('SIM-3B', '忘记后不召回，恢复后可召回', async () => {
  const r = mind.memory.remember({ text: '生命周期测试记忆', gist: '生命周期测试记忆', salience: 0.8, sensitivity: 'normal' })
  assert(r.ok && r.data?.id, '写入：' + JSON.stringify(r).slice(0, 200))
  const id = r.data.id
  assert((await recall('生命周期测试记忆')).includes('生命周期测试记忆'), '写入后应召回')
  const f = mind.memory.forget({ id, reason: '测试忘记' })
  assert(f.ok, '忘记：' + JSON.stringify(f).slice(0, 200))
  assert(!(await recall('生命周期测试记忆')).includes('生命周期测试记忆'), '忘记后不应召回')
  const back = mind.memory.restore({ ids: [id] })
  assert(back.ok, '恢复：' + JSON.stringify(back).slice(0, 200))
  assert((await recall('生命周期测试记忆')).includes('生命周期测试记忆'), '恢复后应召回')
  return '忘记/恢复'
})

await check('SIM-3C', '静音不召回，取消静音恢复', async () => {
  const r = mind.memory.remember({ text: '静音测试记忆', gist: '静音测试记忆', salience: 0.8, sensitivity: 'normal' })
  const id = r.data.id
  assert((await recall('静音测试记忆')).includes('静音测试记忆'), '初始应召回')
  assert(muteMemory(db, id).ok, '静音')
  assert(!(await recall('静音测试记忆')).includes('静音测试记忆'), '静音后不应召回')
  assert(unmuteMemory(db, id).ok, '取消静音')
  assert((await recall('静音测试记忆')).includes('静音测试记忆'), '取消后应召回')
  return '静音/取消'
})

try { mind.close?.() } catch { /* ignore */ }
fs.rmSync(root, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 记忆生命周期（S3）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
