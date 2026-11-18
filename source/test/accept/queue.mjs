#!/usr/bin/env node
/**
 * 持久候选队列验收（QU 系列，D-015 / §3.2 第 15 步 / §16.5-4）。
 *
 * 用法：node test/accept/queue.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { readEvents } from '../../lib/self/eventlog.js'
import { layout } from '../../lib/sys/paths.js'
import { enqueue, commit, fail, reject, queueCounts, duePending, scanAfterRestart } from '../../lib/sem/queue.js'
import { startStateServer } from '../../lib/expose/state.js'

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

function freshEnv(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `qu-${label}-`))
  const dataDir = path.join(root, 'd')
  const mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    root,
    dataDir,
    mind,
    events: () => readEvents(layout(dataDir).events).events,
    cleanup() {
      try {
        mind.close?.()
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

await check('QU-1', '先入队再回话：turn.end 的顺序是 queue → capture', async () => {
  const env = freshEnv('1')
  const r = env.mind.turn.end({ turnId: 'qu-1', reply: '嗯，知道了。', delivered: true, nowMs: T0 })
  assert(r.ok, '收尾应成功')
  const names = (r.data.steps ?? []).map((s) => s.name)
  const qi = names.indexOf('queue')
  const ci = names.indexOf('capture')
  assert(qi >= 0, `应有 queue 步：${names.join(',')}`)
  assert(ci > qi, `queue 必须先于 capture：${names.join(',')}`)
  const row = env.mind.db.prepare("SELECT state FROM candidate_queue WHERE idem_key='qu-1:utterance:default'").get()
  eq(row.state, 'committed', '队列应已提交')
  env.cleanup()
  return names.join(' → ')
})

await check('QU-2', '幂等键：同 turnId 重复收尾只留一条队列记录', async () => {
  const env = freshEnv('2')
  env.mind.turn.end({ turnId: 'qu-2', reply: '第一条', delivered: true, nowMs: T0 })
  const again = env.mind.turn.end({ turnId: 'qu-2', reply: '第一条', delivered: true, nowMs: T0 })
  eq(again.data.duplicate, true, '应幂等')
  const n = env.mind.db.prepare('SELECT COUNT(*) AS c FROM candidate_queue').get().c
  eq(Number(n), 1, '只应有一条')
  env.cleanup()
  return 'duplicate=true，队列 1 条'
})

await check('QU-3', '队列落盘失败 → 不许回话（不产生 utterance 事件）', async () => {
  const env = freshEnv('3')
  env.mind.db.exec('DROP TABLE candidate_queue')
  let threw = null
  try {
    env.mind.turn.end({ turnId: 'qu-3', reply: '这句不该被写下', delivered: true, nowMs: T0 })
  } catch (error) {
    threw = error
  }
  assert(threw, '应抛错')
  assert(String(threw.code ?? '').includes('DATABASE_BUSY'), `错误码：${threw.code}`)
  const utt = env.events().filter((e) => e.type === 'utterance')
  eq(utt.length, 0, '不应写入 utterance 事件')
  env.cleanup()
  return 'DATABASE_BUSY，零事件'
})

await check('QU-4', '状态机：commit 幂等、reject 终态、fail 重试到 failed', async () => {
  const env = freshEnv('4')
  const a = enqueue(env.mind.db, { turnId: 'qa', kind: 'utterance', nowMs: T0 })
  eq(commit(env.mind.db, a.id, { nowMs: T0 }).ok, true, 'commit')
  const twice = commit(env.mind.db, a.id, { nowMs: T0 })
  eq(twice.already, true, 'commit 幂等')
  eq(commit(env.mind.db, a.id).ok === true || commit(env.mind.db, a.id).already === true, true, '再提交不报错')

  const b = enqueue(env.mind.db, { turnId: 'qb', kind: 'utterance', nowMs: T0 })
  eq(reject(env.mind.db, b.id, { reason: 'user_withdrew' }).ok, true, 'reject')
  eq(commit(env.mind.db, b.id).ok, false, 'reject 后不可 commit')

  const c = enqueue(env.mind.db, { turnId: 'qc', kind: 'utterance', nowMs: T0 })
  const f1 = fail(env.mind.db, c.id, { reason: 'retry', nowMs: T0, retryAtMs: T0 + 1000 })
  const f2 = fail(env.mind.db, c.id, { reason: 'retry', nowMs: T0 + 1000 })
  const f3 = fail(env.mind.db, c.id, { reason: 'retry', nowMs: T0 + 2000 })
  eq(f1.state, 'pending', '第 1 次失败仍 pending')
  eq(f2.state, 'pending', '第 2 次失败仍 pending')
  eq(f3.state, 'failed', '第 3 次失败转 failed')
  const counts = queueCounts(env.mind.db)
  eq(counts.committed, 1, 'committed')
  eq(counts.rejected, 1, 'rejected')
  eq(counts.failed, 1, 'failed')
  env.cleanup()
  return 'committed/rejected/failed 各 1'
})

await check('QU-5', '重启扫描：过期 pending 标 expired，不自动续跑', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qu-5-'))
  const dataDir = path.join(root, 'd')
  const old = new Date(T0 - 8 * 86400e3).toISOString()
  let mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  mind.db
    .prepare(
      "INSERT INTO candidate_queue(id, idem_key, session_id, turn_id, kind, payload_json, state, attempts, created_at, updated_at) VALUES('cq_old','old:utterance:default','s','old','utterance','{}','pending',0,?,?)",
    )
    .run(old, old)
  mind.close?.()
  const before = readEvents(layout(dataDir).events).events.length
  mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong', nowMs: T0 })
  const row = mind.db.prepare("SELECT state, last_error FROM candidate_queue WHERE id='cq_old'").get()
  eq(row.state, 'failed', '应标过期')
  eq(row.last_error, 'expired', '原因')
  const after = readEvents(layout(dataDir).events).events.length
  eq(after, before, '不得自动续跑（不新增事件）')
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return 'failed/expired，零重放'
})

await check('QU-6', '可查询：queueCounts 与 /state 的 pending/failed', async () => {
  const env = freshEnv('6')
  for (const t of ['q1', 'q2']) enqueue(env.mind.db, { turnId: t, kind: 'utterance', nowMs: T0 })
  const counts = queueCounts(env.mind.db)
  eq(counts.pending, 2, 'pending 计数')
  const due = duePending(env.mind.db, { nowMs: T0 })
  eq(due.length, 2, '到期可续跑查询')
  env.mind.turn.end({ turnId: 'q-done', reply: '好', delivered: true, nowMs: T0 })
  eq(queueCounts(env.mind.db).committed, 1, 'committed 计数')

  // /state 暴露 pending/failed（白名单字段）
  const srv = await startStateServer({
    port: 0,
    tokenTtlMs: 60_000,
    stateProvider: () => ({ stage: 1, queue: { pending: 3, failed: 2 } }),
  })
  const body = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: srv.port, path: '/state', headers: { host: `127.0.0.1:${srv.port}`, 'x-dsh-mind-token': srv.token } }, (res) => {
      let b = ''
      res.on('data', (c) => {
        b += c
      })
      res.on('end', () => resolve({ status: res.statusCode, body: b }))
    })
    req.on('error', reject)
    req.end()
  })
  eq(body.status, 200, '状态码')
  const j = JSON.parse(body.body)
  eq(j.state.queue.pending, 3, 'queue.pending')
  eq(j.state.queue.failed, 2, 'queue.failed')
  await srv.stop()
  env.cleanup()
  return `pending=${counts.pending}；/state 有 queue`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 持久候选队列验收（D-015 / §16.5-4）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
