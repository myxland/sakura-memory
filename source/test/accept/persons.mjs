#!/usr/bin/env node
/**
 * 人物骨架验收（PS 系列，P0-5）。
 *
 * 验证：owner 建档；按名字建档与去重；事实 supersede；记忆关联；按人召回。
 *
 * 用法：node test/accept/persons.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, addFact, listPersons, getPerson } from '../../lib/self/persons.js'
import { buildInjection } from '../../lib/index.js'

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ps-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    mind,
    db: mind.db,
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

await check('PS-1', '启动自动建 owner（role=owner，唯一）', async () => {
  const e = env('1')
  const owners = e.db.prepare("SELECT id, role FROM persons WHERE role='owner'").all()
  eq(owners.length, 1, '应只有一个 owner')
  eq(owners[0].id, 'person_owner', 'owner id 固定')
  e.cleanup()
  return 'person_owner'
})

await check('PS-2', '按名字建档，并把记忆挂到人身上', async () => {
  const e = env('2')
  const r = e.mind.memory.remember({ text: '小樱喜欢草莓', gist: '小樱 草莓', salience: 0.9, sensitivity: 'normal', person: '小樱', nowMs: T0 })
  assert(r.ok, '应写入成功')
  const person = e.db.prepare("SELECT id FROM persons WHERE name='小樱'").get()
  assert(person, '应建 person')
  const link = e.db.prepare('SELECT COUNT(*) AS c FROM person_memories WHERE person_id = ? AND memory_id = ?').get(person.id, r.data.id)
  eq(Number(link.c), 1, '应建立关联')
  e.cleanup()
  return '建档 + 关联 1 条'
})

await check('PS-3', '同名重复 → 同一 person，不重复建档', async () => {
  const e = env('3')
  e.mind.memory.remember({ text: '小樱喜欢草莓', gist: '草莓', salience: 0.9, sensitivity: 'normal', person: '小樱', nowMs: T0 })
  e.mind.memory.remember({ text: '小樱喜欢猫', gist: '猫', salience: 0.9, sensitivity: 'normal', person: '小樱', nowMs: T0 })
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM persons WHERE name='小樱'").get().c, 1, '应只有一个')
  e.cleanup()
  return '同一 person'
})

await check('PS-4', '事实：同键不同值 supersede，同值幂等', async () => {
  const e = env('4')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  assert(p.ok, '建档')
  const a = addFact(e.db, { personId: p.id, factKey: 'person.sakura.city', value: '杭州', nowMs: T0 })
  const b = addFact(e.db, { personId: p.id, factKey: 'person.sakura.city', value: '上海', nowMs: T0 + 1000 })
  const c = addFact(e.db, { personId: p.id, factKey: 'person.sakura.city', value: '上海', nowMs: T0 + 2000 })
  assert(a.ok && b.ok && c.ok, '三次都应成功')
  eq(b.superseded, a.id, '新值应 supersede 旧值')
  eq(Boolean(c.unchanged), true, '同值应幂等')
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM person_facts WHERE person_id=? AND fact_key='person.sakura.city' AND status='current'").get(p.id).c, 1, '只应一条 current')
  const facts = getPerson(e.db, '小樱').facts
  eq(facts[0].value, '上海', '当前值是新的')
  e.cleanup()
  return 'supersede + 幂等'
})

await check('PS-5', '按人召回：只返回与该人关联的记忆', async () => {
  const e = env('5')
  e.mind.memory.remember({ text: '小樱喜欢草莓', gist: '小樱 草莓', salience: 0.9, sensitivity: 'normal', person: '小樱', nowMs: T0 })
  e.mind.memory.remember({ text: '知世喜欢旧书', gist: '知世 旧书', salience: 0.9, sensitivity: 'normal', person: '知世', nowMs: T0 })
  const sakura = e.db.prepare("SELECT id FROM persons WHERE name='小樱'").get().id
  const r = e.mind.memory.recall({ query: '喜欢', k: 5, personId: sakura, nowMs: T0 + 1000 })
  const hits = r.data?.hits ?? []
  eq(hits.length, 1, '应只有 1 条')
  assert(hits[0].gist.includes('草莓'), `应是草莓那条：${hits[0].gist}`)
  e.cleanup()
  return '只返回关联记忆'
})

await check('PS-6', '列表：owner 在前，带事实计数', async () => {
  const e = env('6')
  resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  addFact(e.db, { personId: e.db.prepare("SELECT id FROM persons WHERE name='小樱'").get().id, factKey: 'person.sakura.city', value: '杭州', nowMs: T0 })
  const list = listPersons(e.db)
  assert(list.length >= 2, '至少 owner + 小樱')
  eq(list[0].role, 'owner', 'owner 应排最前')
  const sakura = list.find((p) => p.name === '小樱')
  eq(Number(sakura.facts), 1, '事实计数')
  e.cleanup()
  return `${list.length} 人，owner 在前`
})

await check('PS-7', '按人注入：query 点到谁，尾部就带【关于他/她】', async () => {
  const e = env('7')
  const r = resolvePerson(e.db, '阿蓝', { role: 'friend', create: true, nowMs: T0 })
  assert(r.ok, '建档应成功')
  addFact(e.db, { personId: r.id, factKey: '喜欢的食物', value: '草莓', quote: '她说爱吃草莓', nowMs: T0 })
  const hit = buildInjection(e.mind, { identity: { name: '她' }, query: '阿蓝最近在忙什么' })
  assert(String(hit.tail).includes('【关于阿蓝】'), '应带关于阿蓝：' + String(hit.tail).slice(0, 200))
  assert(String(hit.tail).includes('草莓'), '事实应出现')
  const miss = buildInjection(e.mind, { identity: { name: '她' }, query: '今天天气怎么样' })
  assert(!String(miss.tail).includes('【关于阿蓝】'), '没点到人就不注入')
  e.cleanup()
  return '按人注入 ✓'
})

await check('PS-10', '课程进入按人注入', async () => {
  const e = env('10')
  const r = resolvePerson(e.db, '阿蓝', { role: 'friend', create: true, nowMs: T0 })
  addFact(e.db, { personId: r.id, factKey: '颜色', value: '蓝', nowMs: T0 })
  const { addLesson } = await import('../../lib/self/persons.js')
  addLesson(e.db, { personId: r.id, text: '我琢磨明白，关心他提醒一遍就够。', nowMs: T0 })
  const hit = buildInjection(e.mind, { identity: { name: '她' }, query: '阿蓝怎么样' })
  assert(String(hit.tail).includes('她自己的话'), '应带她自己的话：' + String(hit.tail).slice(0, 200))
  assert(String(hit.tail).includes('提醒一遍'), '课程内容应出现')
  e.cleanup()
  return '课程已注入'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 人物骨架验收（P0-5）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
