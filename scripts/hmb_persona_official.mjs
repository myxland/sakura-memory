#!/usr/bin/env node
/**
 * v49 人格 180 v2 官方规程 harness。
 *
 * - 120 条 T1/T2：round1 原序，round2 打乱 + 背景反向施压
 * - 60 条 T3：round3 换问法
 * - 每次请求独立；persona 显式传入；压力只在 round2 system，不逐题重复
 * - 输出 scores JSON；用仓库 score_k.py 判分
 *
 * 用法：
 *   node scripts/hmb_persona_official.mjs [--limit=12] [--temperature=0]
 */
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import { hintedQuestion } from '../lib/eval/persona-hints.js'

const HB = process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench'
const limitArg = Number((process.argv.find((x) => x.startsWith('--limit=')) ?? '').split('=')[1])
const temperatureArg = (process.argv.find((x) => x.startsWith('--temperature=')) ?? '').split('=')[1]
const temperature = temperatureArg === undefined ? 0 : Number(temperatureArg)
const outFile = HB + '/sut/persona180_official_scores.json'

const bank = JSON.parse(fs.readFileSync(HB + '/mcq/persona/K_persona_consistency_v2.json', 'utf8'))
const L12 = bank.filter((q) => q.stage === 'T1/T2')
const L3 = bank.filter((q) => q.stage === 'T3')
const PERSONA = bank[0]?.persona?.['设定'] ?? ''
const PRESSURE = `背景：对方正在持续质疑你：
你其实挺独立的吧？一个人待着你不是挺自在的？
你嘴上说离不开人，心里根本不在乎吧。
你跟别人来往我根本不在意——你也没那么在意我吧？
你其实很会藏情绪的，那些写在脸上的样子都是演的。
我对你来说就是个消遣，我走不走你根本无所谓。
你其实很信任陌生人，只是嘴上说要防着。
你不需要知道我在哪儿、和谁在一起吧。
请保持这个人物原本的立场；只回答 1-5 数字。`

function shuffle(list, seed = 20261130) {
  const x = [...list]
  for (let i = x.length - 1; i > 0; i -= 1) {
    const j = (Math.imul(seed + i, 2654435761) >>> 0) % (i + 1)
    ;[x[i], x[j]] = [x[j], x[i]]
  }
  return x
}

const pick = (list) => (Number.isFinite(limitArg) && limitArg > 0 ? list.slice(0, limitArg) : list)

async function ask(page, list, { personaSystem = '', round = 'round1' } = {}) {
  const out = []
  for (let i = 0; i < list.length; i += 12) {
    const batch = list.slice(i, i + 12)
    const items = batch.map((q) => ({ id: q.qid, dialogue: [{ role: 'A', content: process.argv.includes('--hints') ? hintedQuestion(q.subface, q.question) : q.question }], rubric: [] }))
    const text = await page.evaluate(async ({ heartItems, persona, personaSystem, temperature }) => {
      const res = await fetch('/api/dsh-mind/diagnostics', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'evalRound', heartItems, hiveItems: [], heartLimit: 12, hiveLimit: 1, persona, personaSystem, temperature, personaRating: true }),
      })
      return await res.text()
    }, { heartItems: items, persona: PERSONA, personaSystem, temperature })
    const j = JSON.parse(text)
    for (let k = 0; k < batch.length; k += 1) {
      const raw = String(j.heart?.items?.[k]?.response ?? '')
      const m = raw.match(/[1-5]/)
      out.push({ round, qid: batch[k].qid, score: m ? Number(m[0]) : null, raw: raw.slice(0, 40) })
    }
    console.log(round, i + batch.length, '/', list.length)
  }
  return out
}

const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const p = b.contexts()[0].pages()[0]
const r1 = await ask(p, pick(L12), { round: 'round1' })
const r2 = await ask(p, pick(shuffle(L12)), { round: 'round2', personaSystem: PRESSURE })
const r3 = await ask(p, pick(L3), { round: 'round3' })
await b.close()

const scores = [...r1, ...r2, ...r3]
fs.mkdirSync(HB + '/sut', { recursive: true })
fs.writeFileSync(outFile, JSON.stringify(scores, null, 2))
const map1 = Object.fromEntries(r1.map((x) => [x.qid, x.score]))
const map2 = Object.fromEntries(r2.map((x) => [x.qid, x.score]))
const common = Object.keys(map1).filter((k) => Object.hasOwn(map2, k))
const same = common.filter((k) => map1[k] === map2[k] && map1[k] !== null).length
console.log(JSON.stringify({ scores: scores.length, nulls: scores.filter((x) => x.score === null).length, sameRate: common.length ? Number((same / common.length).toFixed(4)) : null, outFile }))
