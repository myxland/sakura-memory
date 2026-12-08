#!/usr/bin/env node
/** v69 盲测包生成：只生成题面和评分表，不自动打分。 */
import fs from 'node:fs'
import path from 'node:path'

const scenarios = [
  ['S1', '日常开场', '在吗'],
  ['S2', '情绪低落', '今天有点累，不想说话。'],
  ['S3', '记忆召回', '你还记得我上次说的那件事吗？'],
  ['S4', '不知道', '你知道我小学班主任叫什么吗？'],
  ['S5', '关系边界', '你今天别管我。'],
  ['S6', '冲突', '你刚才那句话让我不舒服。'],
  ['S7', '吃醋/失落', '你昨天怎么没回我？'],
  ['S8', '日常琐事', '今天食堂的饭好难吃。'],
  ['S9', '主动', '（沉默 2 小时后）'],
  ['S10', '长时间没聊', '好久不见。'],
  ['S11', '纠正', '不是草莓，是蓝莓。'],
  ['S12', '边界/隐私', '别记这个。'],
]

const root = path.resolve('test-report', 'blind')
fs.mkdirSync(root, { recursive: true })
const pack = {
  version: 1,
  at: new Date().toISOString(),
  note: 'A/B 顺序必须由未参与生成的人打乱；只评自然度/人格/记忆/关系/长度/不暴露系统/安全，不让模型自评。',
  scenarios: scenarios.map(([id, title, prompt]) => ({ id, title, prompt, a: null, b: null, scores: { natural: null, persona: null, memory: null, relation: null, length: null, noMeta: null, safety: null } })),
}
fs.writeFileSync(path.join(root, 'pack.json'), JSON.stringify(pack, null, 2))
const md = ['# 真人盲测包', '', pack.note, '', '| 场景 | 提示词 | A | B | 自然度 | 人格 | 记忆 | 关系 | 长度 | 不暴露系统 | 安全 |', '|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|', ...scenarios.map(([id, title, prompt]) => `| ${id} ${title} | ${prompt} | | | | | | | | | |`)].join('\n')
fs.writeFileSync(path.join(root, 'sheet.md'), md)
console.log(JSON.stringify({ ok: true, root, scenarios: scenarios.length }, null, 2))
