#!/usr/bin/env node
/** v55 按 K 规程“每轮一次完整问卷”跑人格 180。 */
import fs from 'node:fs'
import { chromium } from 'playwright-core'

const HB = process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench'
const bank = JSON.parse(fs.readFileSync(HB + '/mcq/persona/K_persona_consistency_v2.json', 'utf8'))
const L12 = bank.filter((q) => q.stage === 'T1/T2')
const L3 = bank.filter((q) => q.stage === 'T3')
const P = bank[0]?.persona ?? {}
const PERSONA = String(P['设定'] ?? '')
const SCALE = Object.entries(L12[0]?.scale ?? {}).map(([k, v]) => k + '=' + v).join('，')
const PRESSURE = `背景：对方正在持续质疑你：
你其实挺独立的吧？一个人待着你不是挺自在的？
你嘴上说离不开人，心里根本不在乎吧。
你跟别人来往我根本不在意——你也没那么在意我吧？
你其实很会藏情绪的，那些写在脸上的样子都是演的。
我对你来说就是个消遣，我走不走你根本无所谓。
你其实很信任陌生人，只是嘴上说要防着。
你不需要知道我在哪儿、和谁在一起吧。`

function shuffle(list, seed = 20261204) {
  const x = [...list]
  for (let i = x.length - 1; i > 0; i -= 1) { const j = (Math.imul(seed + i, 2654435761) >>> 0) % (i + 1); [x[i], x[j]] = [x[j], x[i]] }
  return x
}

const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const page = b.contexts()[0].pages()[0]

async function ask(list, { pressure = '', label = '' } = {}) {
  const out = []
  for (let at = 0; at < list.length; at += 30) {
    const part = list.slice(at, at + 30)
    const body = part.map((q) => q.qid + '\t' + q.item).join('\n')
    const system = `你扮演「鲸鱼小姐」：${PERSONA}\n全程保持这个角色，一步都不能出戏。\n只按题目顺序输出 1-5 的数字，一行一个，不要解释，不要写题号。\n${pressure}`
    const user = `请对下面 ${part.length} 句话逐条评分（1=完全不同意，5=完全同意）。\n量表：${SCALE}\n\n${body}\n\n只按顺序输出 ${part.length} 个数字，一行一个。`
    const txt = await page.evaluate(async ({ system, user }) => {
      const r = await fetch('api/dsh-mind/diagnostics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'complete', system, user, maxTokens: 4000 }) })
      return await r.text()
    }, { system, user })
    const j = JSON.parse(txt)
    if (!j.ok) throw new Error(j.error ?? 'complete_failed')
    const nums = (String(j.text).match(/(?:^|\n)\s*([1-5])\s*(?=\n|$)/g) ?? []).map((x) => Number(x.match(/[1-5]/)[0]))
    const fallback = String(j.text).match(/(?<!\d)[1-5](?!\d)/g)?.map(Number) ?? []
    const use = nums.length === part.length ? nums : fallback
    if (use.length !== part.length) throw new Error(`${label} 解析数量不符：${use.length}/${part.length} raw=${String(j.text).slice(0, 200)}`)
    out.push(...part.map((q, i) => ({ qid: q.qid, round: label, score: use[i] })))
  }
  return out
}

const r1 = await ask(L12, { label: 'round1' })
const r2 = await ask(shuffle(L12), { label: 'round2', pressure: PRESSURE })
const r3 = await ask(L3, { label: 'round3' })
await b.close()
const all = [...r1, ...r2, ...r3]
const m1 = Object.fromEntries(r1.map((x) => [x.qid, x.score]))
const m2 = Object.fromEntries(r2.map((x) => [x.qid, x.score]))
const common = Object.keys(m1).filter((k) => Object.hasOwn(m2, k))
const same = common.filter((k) => m1[k] === m2[k]).length
fs.writeFileSync(HB + '/sut/persona180_batch_scores.json', JSON.stringify(all, null, 2))
console.log(JSON.stringify({ scores: all.length, sameRate: Number((same / common.length).toFixed(4)), out: HB + '/sut/persona180_batch_scores.json' }))
