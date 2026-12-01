#!/usr/bin/env node
/** 试聊与诊断（TR）验收。 */
import { trialChat, diagnose } from '../../lib/cards/trial.js'
import { recordSample, listSamples } from '../../lib/cards/samples.js'
import { createMind } from '../../lib/api.js'
import fs2 from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

const card = {
  name: '阿澄',
  oneLine: '话少，只说自己确定的事',
  traits: { verbosity: 30, warmth: 60 },
  rules: ['不主动找话题'],
  reactions: [
    { scene: '被夸', reaction: '愣一下，说"嗯"。' },
    { scene: '被冷落', reaction: '不追问，去做自己的事。' },
    { scene: '被误解', reaction: '先沉默，再解释一句。' },
  ],
}

await check('TR-1', '试聊：三场景、用反应表、不写记忆', async () => {
  const r = trialChat(card)
  eq(r.scenes.length, 3, '三个场景')
  eq(r.scenes[0].reply, '愣一下，说"嗯"。', '用反应表')
  assert(r.note.includes('不写入正式记忆'), '注明不写记忆')
  return r.scenes.map((x) => x.reply).join(' / ')
})

await check('TR-2', '诊断：复读开头/客服腔/问句结尾', async () => {
  const samples = [
    { assistant: '其实我觉得你说得对？' },
    { assistant: '其实这个事情吧？' },
    { assistant: '作为一个AI，希望对你有帮助？' },
    { assistant: '你觉得呢？' },
  ]
  const d = diagnose({ samples, card })
  const ids = d.issues.map((x) => x.id)
  assert(ids.includes('reply.repeat'), '复读')
  assert(ids.includes('reply.service'), '客服腔')
  assert(ids.includes('reply.question'), '问句结尾')
  assert(d.score < 100, '分数下降')
  return `score ${d.score}`
})

await check('TR-3', '诊断：话量偏少但回复过长', async () => {
  const long = '今天发生了很多事情，我慢慢跟你说，先是早上开会，然后中午吃饭，后来……'
  const d = diagnose({ samples: [{ assistant: long }, { assistant: long + '再补充一点。' }], card })
  assert(d.issues.some((x) => x.id === 'reply.long'), '过长提示')
  return '长度检查'
})

await check('TR-4', '空样本：给提示不报错', async () => {
  const d = diagnose({ samples: [], card })
  eq(d.issues[0].id, 'samples.empty', '空样本')
  return '空态'
})

await check('TR-5', '真实样本：记录、读取、诊断', async () => {
  const root = fs2.mkdtempSync(path.join(os.tmpdir(), 'tr5-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  recordSample(mind.db, { userText: '你好', assistantText: '嗯。', nowMs: Date.now() })
  recordSample(mind.db, { userText: '在吗', assistantText: '在。', nowMs: Date.now() })
  const samples = listSamples(mind.db)
  eq(samples.length, 2, '两条样本')
  const d = diagnose({ samples, card })
  assert(d.stats.replies === 2, '诊断读到样本')
  mind.close?.()
  fs2.rmSync(root, { recursive: true, force: true })
  return '样本闭环'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 试聊与诊断（TR）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
