#!/usr/bin/env node
/**
 * 714 适配器验收（EV714）：用合成 fixture 验证校验、导出、判分，不依赖网络。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { verify, exportPrompts, grade, historyFor } from '../../scripts/eval-714.mjs'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ev714-'))
  fs.mkdirSync(path.join(root, 'histories'), { recursive: true })
  fs.mkdirSync(path.join(root, 'review-only'), { recursive: true })
  const hist = [
    { 轮次: 1, 逻辑时间: '2026-11-01T21:00:00+08:00', 用户消息: '今天加班', 助手回复: '又加班？' },
    { 轮次: 2, 逻辑时间: '2026-11-01T21:05:00+08:00', 用户消息: '嗯', 助手回复: '吃饭没' },
  ]
  fs.writeFileSync(path.join(root, 'histories/P01.jsonl'), hist.map((x) => JSON.stringify(x)).join('\n'))
  const hsha = sha(path.join(root, 'histories/P01.jsonl'))
  const inputs = [
    { id: 'q1', persona: 'P01', history_file: 'histories/P01.jsonl', history_sha256: hsha, now: '2026-11-01T21:03:00+08:00', cutoff_turn: 1, question: '我今天特别累' },
  ]
  fs.writeFileSync(path.join(root, 'exam-inputs.jsonl'), inputs.map((x) => JSON.stringify(x)).join('\n'))
  fs.writeFileSync(path.join(root, 'review-only/answer-key.jsonl'), JSON.stringify({ id: 'q1', persona: 'P01', answer: '几点到家的' }))
  const files = { 'exam-inputs.jsonl': sha(path.join(root, 'exam-inputs.jsonl')), 'review-only/answer-key.jsonl': sha(path.join(root, 'review-only/answer-key.jsonl')), 'histories/P01.jsonl': hsha }
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ version: 'x', strict_timegrid_instances: 1, personas: ['P01'], file_sha256: files }))
  return root
}

await check('EV714-1', '离线校验：哈希/题数/cutoff', async () => {
  const root = fixture()
  const v = verify({ root })
  eq(v.instances, 1, '题数')
  const rec = { id: 'q1', persona: 'P01', history_file: 'histories/P01.jsonl', now: '2026-11-01T21:03:00+08:00' }
  eq(historyFor(root, rec).length, 1, 'cutoff 前只有 1 轮')
  fs.rmSync(root, { recursive: true, force: true })
  return '校验通过'
})

await check('EV714-2', '导出 prompt：只带 cutoff 前历史', async () => {
  const root = fixture()
  const out = path.join(root, 'prompts.jsonl')
  const r = exportPrompts({ root, out })
  eq(r.count, 1, '导出一题')
  const line = JSON.parse(fs.readFileSync(out, 'utf8').trim())
  assert(line.prompt.includes('今天加班'), '含历史')
  assert(!line.prompt.includes('吃饭没'), '不含 cutoff 后回复')
  assert(line.prompt.includes('我今天特别累'), '含问题')
  fs.rmSync(root, { recursive: true, force: true })
  return 'prompt 边界'
})

await check('EV714-3', '判分：命中/未命中/未作答', async () => {
  const root = fixture()
  const r1 = grade({ root, answers: [{ id: 'q1', answer: '几点到家的？' }] })
  eq(r1.pass, 1, '应判对')
  const r2 = grade({ root, answers: [{ id: 'q1', answer: '注意休息' }] })
  eq(r2.pass, 0, '应判错')
  const r3 = grade({ root, answers: [] })
  eq(r3.unanswered, 1, '未作答计数')
  fs.rmSync(root, { recursive: true, force: true })
  return '判分'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 714 适配器验收（EV714）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
