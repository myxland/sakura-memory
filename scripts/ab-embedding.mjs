#!/usr/bin/env node
/** P2-04 真实 A/B：本地 BGE-small vs 在线 text-embedding-v2；同一查询集，不写库。 */
import fs from 'node:fs'
import path from 'node:path'
import { createOnnxEmbedder, cosine } from '../lib/sem/embedding.js'
import { createOnlineEmbedder } from '../lib/sem/online-embedding.js'

const fixtures = [
  ['下雨', '今天下雨了，记得带伞'], ['乌龙茶', '她喜欢喝乌龙茶'], ['上次的书', '上次说的书还没聊完'], ['海边', '周末想去海边'], ['团子', '猫叫团子'],
  ['报表', '工作报表还没交'], ['失眠', '最近失眠'], ['生日', '她生日在下个月'], ['香菜', '讨厌香菜'], ['跑步', '早上跑步'],
  ['雨伞', '包里放一把雨伞'], ['咖啡', '下午喝咖啡'], ['电影', '想看那部电影'], ['地铁', '地铁二号线'], ['加班', '今晚加班'],
  ['考试', '下周考试'], ['周杰伦', '喜欢周杰伦'], ['冰淇淋', '想吃冰淇淋'], ['散步', '饭后散步'], ['钥匙', '钥匙放桌上'],
  ['牛奶', '早餐喝牛奶'], ['火锅', '想吃火锅'], ['爬山', '周末去爬山'], ['迟到', '今天迟到了'], ['工资', '工资到账'],
  ['猫粮', '买猫粮'], ['酒店', '订酒店'], ['雨衣', '带雨衣'], ['同事', '同事请假'], ['生日礼物', '准备生日礼物'],
]

function score(vectors, queries, k = 5) {
  let rsum = 0
  let msum = 0
  const rows = []
  for (let i = 0; i < queries.length; i += 1) {
    const q = queries[i]
    const ranked = vectors.map((v, j) => ({ j, s: v && q ? cosine(q, v) : -1 })).sort((a, b) => b.s - a.s).slice(0, k)
    const top = ranked.map((x) => x.j)
    const hit = top.includes(i)
    const rank = top.indexOf(i)
    const recall = hit ? 1 : 0
    const mrr = rank >= 0 ? 1 / (rank + 1) : 0
    rsum += recall
    msum += mrr
    rows.push({ query: fixtures[i][0], top, hit, mrr })
  }
  const n = queries.length || 1
  return { cases: rows.length, recallAtK: Number((rsum / n).toFixed(4)), mrr: Number((msum / n).toFixed(4)), rows }
}

const local = await createOnnxEmbedder({})
const online = await createOnlineEmbedder({ timeoutMs: 20000 })
const texts = fixtures.map((x) => x[1])
const queries = fixtures.map((x) => x[0])
const report = { at: new Date().toISOString(), cases: fixtures.length, local: { available: local.available, dim: local.dim ?? null }, online: { available: online.available, model: online.model ?? null, dim: online.dim ?? null } }
try {
  const lv = local.available ? await local.embed(texts) : []
  const lq = local.available ? await local.embed(queries) : []
  report.local.metrics = local.available ? score(lv, lq) : { blocked: local.reason ?? 'unavailable' }
  const ov = online.available ? await online.embed(texts) : []
  const oq = online.available ? await online.embed(queries) : []
  const onlineOk = online.available && ov.filter(Boolean).length === texts.length && oq.filter(Boolean).length === queries.length
  report.online.metrics = onlineOk ? score(ov, oq) : { blocked: online.available ? 'online_embed_failed' : (online.reason ?? 'unavailable') }
  if (report.local.metrics && report.online.metrics && report.local.metrics.recallAtK !== undefined && report.online.metrics.recallAtK !== undefined) {
    report.delta = { recallAtK: Number((report.online.metrics.recallAtK - report.local.metrics.recallAtK).toFixed(4)), mrr: Number((report.online.metrics.mrr - report.local.metrics.mrr).toFixed(4)) }
  }
  fs.mkdirSync('test/accept/out', { recursive: true })
  fs.writeFileSync(path.join('test/accept/out', 'embedding-ab.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ local: report.local.metrics, online: report.online.metrics, delta: report.delta ?? null }, null, 2))
} finally {
  await local.close?.()
  await online.close?.()
}
