#!/usr/bin/env node
/**
 * 人物字段加密验收（PC 系列，P1-6 / §12.6）。
 *
 * 验证：敏感人物事实落库为密文；有 KEK 才解得开；无 KEK 不返回明文；
 *       同值重复写入仍幂等；非敏感字段保持明文。
 *
 * 用法：node test/accept/person-crypto.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, addFact, getPerson, personBrief } from '../../lib/self/persons.js'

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pc-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    mind,
    db: mind.db,
    kek: mind.kek,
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

await check('PC-1', '敏感事实落库为密文，带 sensitivity', async () => {
  const e = env('1')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  const r = addFact(e.db, { personId: p.id, factKey: 'person.sakura.phone', value: '13812345678', quote: '电话是 13812345678', sensitivity: 'sensitive', kek: e.kek, nowMs: T0 })
  assert(r.ok, '写事实应成功')
  const raw = e.db.prepare('SELECT value, quote, sensitivity FROM person_facts WHERE id = ?').get(r.id)
  assert(String(raw.value).startsWith('enc:v1:'), `库里应是密文：${String(raw.value).slice(0, 20)}`)
  assert(String(raw.quote).startsWith('enc:v1:'), 'quote 也应加密')
  eq(raw.sensitivity, 'sensitive', 'sensitivity 列')
  e.cleanup()
  return 'value/quote 密文'
})

await check('PC-2', '有 KEK 解密；无 KEK 不返回明文', async () => {
  const e = env('2')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  addFact(e.db, { personId: p.id, factKey: 'person.sakura.phone', value: '13812345678', sensitivity: 'sensitive', kek: e.kek, nowMs: T0 })
  const ok = getPerson(e.db, '小樱', { kek: e.kek })
  eq(ok.facts[0].value, '13812345678', '有 KEK 应还原')
  const noKek = getPerson(e.db, '小樱')
  eq(noKek.facts[0].value, null, '无 KEK 不得返回密文或明文')
  e.cleanup()
  return '有/无 KEK 行为正确'
})

await check('PC-3', '人物简报：有 KEK 才拼出明文事实', async () => {
  const e = env('3')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  addFact(e.db, { personId: p.id, factKey: 'person.sakura.city', value: '杭州', sensitivity: 'sensitive', kek: e.kek, nowMs: T0 })
  const brief = personBrief(e.db, p.id, { kek: e.kek })
  assert(brief.includes('杭州'), `简报应含明文：${brief}`)
  const noKek = personBrief(e.db, p.id)
  assert(!noKek.includes('杭州'), '无 KEK 不得泄露')
  e.cleanup()
  return brief
})

await check('PC-4', '同值重复写入仍幂等（比较前先解密）', async () => {
  const e = env('4')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  const a = addFact(e.db, { personId: p.id, factKey: 'person.sakura.phone', value: '13812345678', sensitivity: 'sensitive', kek: e.kek, nowMs: T0 })
  const b = addFact(e.db, { personId: p.id, factKey: 'person.sakura.phone', value: '13812345678', sensitivity: 'sensitive', kek: e.kek, nowMs: T0 + 1000 })
  assert(b.ok && b.unchanged, `应幂等：${JSON.stringify(b)}`)
  eq(b.id, a.id, '同一条')
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM person_facts WHERE person_id=? AND fact_key='person.sakura.phone' AND status='current'").get(p.id).c, 1, '只一条 current')
  e.cleanup()
  return '幂等'
})

await check('PC-5', '非敏感事实保持明文（不无谓加密）', async () => {
  const e = env('5')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  const r = addFact(e.db, { personId: p.id, factKey: 'person.sakura.city', value: '杭州', sensitivity: 'normal', kek: e.kek, nowMs: T0 })
  const raw = e.db.prepare('SELECT value FROM person_facts WHERE id = ?').get(r.id)
  eq(raw.value, '杭州', '普通字段应明文')
  e.cleanup()
  return '明文'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 人物字段加密验收（P1-6）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
