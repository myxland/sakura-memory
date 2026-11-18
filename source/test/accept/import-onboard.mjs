#!/usr/bin/env node
/**
 * D-034 验收：§8 首启与导入。
 *
 * 覆盖：
 *   OB —— 首启三件事里的「起名/称呼」与 §8.2 可核对回执
 *   IM —— 三种导入模式、三条边界、导入报告
 *
 * 用法：node test/accept/import-onboard.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { readEvents } from '../../lib/self/eventlog.js'
import { MAX_HANDOFF_CHARS } from '../../lib/port/import.js'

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

function freshEnv(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `io-${label}-`))
  const dataDir = path.join(root, 'd')
  const mind = createMind({ dataDir, keystore: path.join(root, 'k') })
  return {
    root,
    dataDir,
    mind,
    events: () => {
      const f = path.join(dataDir, 'events.jsonl')
      return fs.existsSync(f) ? (readEvents(f).events ?? []) : []
    },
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

// ── 首启 ─────────────────────────────────────────────────────
await check('OB-1', 'onboard 写用户配置 + 审计事件，不冒充她的话', async () => {
  const env = freshEnv('ob1')
  const before = env.events().length
  const r = env.mind.memory.onboard({ name: '小樱', address: '你' })
  eq(r.ok, true, 'onboard 应成功')
  const f = path.join(env.dataDir, 'identity.json')
  assert(fs.existsSync(f), '应写 identity.json')
  const saved = JSON.parse(fs.readFileSync(f, 'utf8'))
  eq(saved.name, '小樱', '名字')
  eq(saved.address, '你', '称呼')
  const evs = env.events()
  const added = evs.slice(before)
  assert(added.some((e) => e.type === 'system_audit' && String(e.note ?? '').startsWith('onboard:')), '应写审计事件')
  eq(added.filter((e) => e.type === 'utterance').length, 0, '不得写成她自己的 utterance')
  env.cleanup()
  return `identity.json + 审计事件；无 utterance`
})

await check('OB-2', '首句回执：来自真实写入，「首次」标记正确，可关闭', async () => {
  const env = freshEnv('ob2')
  const r1 = env.mind.memory.remember({ text: '我叫小樱，请多指教', gist: 'g', salience: 0.9, sensitivity: 'normal' })
  const rc = r1.data.receipt
  assert(rc && typeof rc.sentence === 'string', '应带回执')
  assert(rc.sentence.startsWith('我记住了：'), `回执格式：${rc.sentence}`)
  assert(rc.sentence.includes('我叫小樱'), '回执必须来自真实写入的原话')
  eq(rc.first, true, '首次应标 first:true')
  eq(rc.id, r1.data.id, '回执应指向真实写入的那条')
  const r2 = env.mind.memory.remember({ text: '第二条', gist: 'g', salience: 0.9, sensitivity: 'normal' })
  eq(r2.data.receipt.first, false, '第二次不应再标首次')
  const r3 = env.mind.memory.remember({ text: '第三条', gist: 'g', salience: 0.9, sensitivity: 'normal', receipt: false })
  eq(r3.data.receipt, null, 'receipt:false 时不应产出回执')
  env.cleanup()
  return `「${rc.sentence}」；first=true→false；可关闭`
})

await check('OB-3', '写入失败时不得出现回执', async () => {
  const env = freshEnv('ob3')
  let threw = null
  try {
    env.mind.memory.remember({ text: '', gist: 'g', salience: 0.9, sensitivity: 'normal' })
  } catch (error) {
    threw = error
  }
  assert(threw, '空正文应抛错')
  env.cleanup()
  return `抛错（${threw.message.slice(0, 30)}），没有回执`
})

// ── 导入 ─────────────────────────────────────────────────────
await check('IM-1', 'A 交接单：正文超上限整份拒收', async () => {
  const env = freshEnv('im1')
  const long = '啊'.repeat(MAX_HANDOFF_CHARS + 1)
  const r = await env.mind.memory.import({ mode: 'A', text: long })
  eq(r.ok, false, '应拒收')
  assert(String(r.error?.reason_code ?? '').startsWith('handoff_too_long'), `原因应是超长：${JSON.stringify(r.error)}`)
  assert(String(r.error?.message ?? '').includes(String(MAX_HANDOFF_CHARS)), '应说明上限')
  eq(fs.existsSync(path.join(env.dataDir, 'seeds.json')), false, '拒收时不得落盘种子')
  env.cleanup()
  return `> ${MAX_HANDOFF_CHARS} 字符整份拒收，且没有落盘`
})

await check('IM-2', 'A 交接单：正常导入写种子 + 事件流只记引用不记正文', async () => {
  const env = freshEnv('im2')
  const r = await env.mind.memory.import({ mode: 'A', text: '她喜欢在放学后绕远路回家。\n\n她说那样能多看一眼樱花。' })
  eq(r.ok, true, '应成功')
  assert(r.data.seeds.length >= 2, `应至少 2 条种子，实际 ${r.data.seeds.length}`)
  const seeds = JSON.parse(fs.readFileSync(path.join(env.dataDir, 'seeds.json'), 'utf8')).items
  assert(seeds.length >= 2, 'seeds.json 应落盘')
  const seedEvents = env.events().filter((e) => e.type === 'seed')
  assert(seedEvents.length >= 1, '事件流应有 seed 记录')
  for (const e of seedEvents) {
    assert(Array.isArray(e.refs) && e.refs.length > 0, 'seed 事件必须带 refs')
    for (const forbidden of ['text', 'content', 'body', 'quote', 'detail', 'gist']) {
      assert(e[forbidden] === undefined, `seed 事件不得含正文字段 ${forbidden}`)
    }
  }
  env.cleanup()
  return `${seeds.length} 条种子；seed 事件 ${seedEvents.length} 条，仅带 refs`
})

await check('IM-3', '边界：已有起点时拒绝再次导入', async () => {
  const env = freshEnv('im3')
  await env.mind.memory.import({ mode: 'A', text: '第一批起点材料。' })
  const r = await env.mind.memory.import({ mode: 'A', text: '第二批不该进来。' })
  eq(r.ok, false, '应拒绝')
  assert(String(r.error?.reason_code ?? '').startsWith('already_has_origin'), `原因：${JSON.stringify(r.error)}`)
  env.cleanup()
  return '第二次导入被拒（already_has_origin）'
})

await check('IM-4', 'B1 本地抽取：种子 + 待审候选，候选在审批前不可召回', async () => {
  const env = freshEnv('im4')
  const r = await env.mind.memory.import({
    mode: 'B1',
    text: '她说「诶嘿嘿」。你叫她小樱。最喜欢草莓。最讨厌魔芋。手机号 13812345678。',
  })
  eq(r.ok, true, '应成功')
  assert(r.data.seeds.length >= 3, `应抽到 ≥3 条种子，实际 ${r.data.seeds.length}`)
  assert(r.data.candidates.length >= 1, '应至少 1 条候选')
  eq(r.data.discarded.suspected_private >= 1, true, '隐私片段应被丢弃并计数')
  const rec = env.mind.memory.recall({ query: '她说' })
  eq((rec.data?.hits ?? []).length, 0, '待审候选不应被召回')
  const row = env.mind.db.prepare("SELECT review, epistemic_status FROM memories LIMIT 1").get()
  eq(row.review, 'quarantined', '候选应隔离')
  eq(row.epistemic_status, 'hypothesis', '候选应是假设')
  env.cleanup()
  return `${r.data.seeds.length} 种子 / ${r.data.candidates.length} 候选（quarantined，召回 0）`
})

await check('IM-5', 'B2 模型蒸馏：必须显式确认外发，且没有模型时不假装成功', async () => {
  const env = freshEnv('im5')
  const noAck = await env.mind.memory.import({ mode: 'B2', text: '一些聊天记录内容。' })
  eq(noAck.ok, false, '未确认外发应拒绝')
  eq(noAck.error.reason_code, 'external_not_acknowledged', '原因应是未确认')
  const env2 = freshEnv('im5b')
  const noModel = await env2.mind.memory.import({ mode: 'B2', text: '一些聊天记录内容。', acknowledgeExternal: true })
  eq(noModel.ok, false, '没有蒸馏器应失败')
  eq(noModel.error.reason_code, 'model_unavailable', '应明确报模型不可用')
  const env3 = freshEnv('im5c')
  const okr = await env3.mind.memory.import({
    mode: 'B2',
    text: '一些聊天记录内容。',
    acknowledgeExternal: true,
    distiller: () => ({ seeds: [{ text: '蒸馏出来的一条起点材料', position: 1, kind: '蒸馏' }], candidates: [] }),
  })
  eq(okr.ok, true, '有蒸馏器时应成功')
  assert(okr.data.seeds.length === 1, '应采信蒸馏器结果')
  env.cleanup()
  env2.cleanup()
  env3.cleanup()
  return '未确认→拒绝；无模型→model_unavailable；有蒸馏器→成功'
})

await check('IM-6', '导入报告字段完整（含丢弃原因分布与未迁移清单）', async () => {
  const env = freshEnv('im6')
  const r = await env.mind.memory.import({ mode: 'B1', text: '她说「诶嘿嘿」。最喜欢草莓。' })
  const rep = r.data
  for (const k of ['mode', 'read', 'skipped', 'seeds', 'candidates', 'discarded', 'notMigrated']) {
    assert(k in rep, `报告缺字段 ${k}`)
  }
  for (const k of ['no_quote', 'too_short', 'duplicate', 'suspected_private']) {
    assert(typeof rep.discarded[k] === 'number', `丢弃分布缺 ${k}`)
  }
  for (const k of ['days', 'scars', 'refusals', 'diary']) {
    assert(typeof rep.notMigrated[k] === 'number', `未迁移清单缺 ${k}`)
  }
  eq(rep.notMigrated.days, 1, '天数应回第 1 天')
  env.cleanup()
  return `read/skipped/seeds/candidates/discarded/notMigrated 齐全；天数=1`
})

await check('IM-7', '无引用的候选一律丢弃并计数', async () => {
  const env = freshEnv('im7')
  const r = await env.mind.memory.import({
    mode: 'B2',
    acknowledgeExternal: true,
    text: 'x',
    distiller: () => ({
      seeds: [{ text: '一条有引用的种子材料', position: 1 }],
      candidates: [{ text: '没有引用的判断', quote: '' }, { text: '有引用的判断', quote: '原话在这里' }],
    }),
  })
  eq(r.ok, true, '应成功')
  eq(r.data.discarded.no_quote, 1, '无引用应计 1 条')
  eq(r.data.candidates.length, 1, '只有带引用的候选留下')
  env.cleanup()
  return '无引用 1 条被丢弃；带引用 1 条进入候选'
})

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# D-034 §8 首启与导入 验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
process.exit(summary.fail > 0 ? 1 : 0)
