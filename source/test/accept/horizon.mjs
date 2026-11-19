#!/usr/bin/env node
/** 前瞻记忆与程序记忆（HOR）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { makePromise } from '../../lib/self/promises.js'
import { recordProcedure, listProcedures, procedureBrief, reviseProcedure, procedureFixHint } from '../../lib/self/procedures.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hor-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('HOR-1', '约定进注入：答应过的事会被提醒', async () => {
  const e = env()
  const r = makePromise({ db: e.db, text: '明天提醒你吃饭', dueAt: new Date(T0 + 86400000).toISOString(), nowMs: T0 })
  assert(r.ok, '建承诺：' + JSON.stringify(r))
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '今天怎么样' })
  const blob1 = String(inj.tail) + ' ' + String(inj.state)
  assert(blob1.includes('答应过'), '应注入答应过：' + blob1.slice(0, 200))
  assert(String(inj.tail).includes('吃饭'), '承诺内容')
  e.cleanup()
  return '承诺注入'
})

await check('HOR-2', '程序记忆：同名合并、成功失败计数', async () => {
  const e = env()
  recordProcedure(e.db, { name: '回帖', steps: ['读帖', '接一句'], success: true, nowMs: T0 })
  recordProcedure(e.db, { name: '回帖', steps: ['读帖', '问一句'], success: false, nowMs: T0 })
  const p = listProcedures(e.db)[0]
  eq(p.name, '回帖', '名字')
  eq(p.success, 1, '成功')
  eq(p.fail, 1, '失败')
  eq(p.steps[1], '问一句', '步骤更新')
  e.cleanup()
  return '合并计数'
})

await check('HOR-3', '任务类 query 才注入做法', async () => {
  const e = env()
  recordProcedure(e.db, { name: '写周报', steps: ['列事实', '写结论'], success: true, nowMs: T0 })
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '帮我做一下周报' })
  const blob2 = String(inj.tail) + ' ' + String(inj.state)
  assert(blob2.includes('【做法】'), '应注入做法：' + blob2.slice(0, 200))
  const inj2 = buildInjection(e.mind, { identity: { name: '她' }, query: '今天天气不错' })
  assert(!(String(inj2.tail) + ' ' + String(inj2.state)).includes('【做法】'), '闲聊不注入')
  e.cleanup()
  return '条件注入'
})

await check('PROC-2', '失败后改步骤，并给换个做法的提示', async () => {
  const e = env()
  recordProcedure(e.db, { name: '回帖', steps: ['读帖', '问一句'], success: false, nowMs: T0 })
  recordProcedure(e.db, { name: '回帖', steps: ['读帖', '问一句'], success: false, nowMs: T0 })
  assert(procedureFixHint(e.db, { name: '回帖' }).includes('换个做法'), '提示')
  const r = reviseProcedure(e.db, { name: '回帖', steps: ['读帖', '接一句'], nowMs: T0 })
  assert(r.ok, '改步骤')
  eq(listProcedures(e.db)[0].steps[1], '接一句', '新步骤')
  e.cleanup()
  return '修正'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 前瞻/程序记忆（HOR）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
