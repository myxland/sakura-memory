#!/usr/bin/env node
/** P2-04：30 条真实样本的 recall@5 / MRR / 误召回率。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { runRetrievalBench } from '../../lib/eval/retrieval-bench.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-real-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
const fixtures = [
  ['下雨带伞', '今天下雨了，记得带伞'],
  ['乌龙茶', '她喜欢喝乌龙茶'],
  ['上次的书', '上次说的书还没聊完'],
  ['海边', '周末想去海边'],
  ['团子', '猫叫团子'],
  ['报表', '工作报表还没交'],
  ['失眠', '最近失眠'],
  ['生日', '她生日在下个月'],
  ['香菜', '讨厌香菜'],
  ['跑步', '早上跑步'],
  ['雨伞', '包里放一把雨伞'],
  ['咖啡', '下午喝咖啡'],
  ['电影', '想看那部电影'],
  ['地铁', '地铁二号线'],
  ['加班', '今晚加班'],
  ['考试', '下周考试'],
  ['周杰伦', '喜欢周杰伦'],
  ['冰淇淋', '想吃冰淇淋'],
  ['散步', '饭后散步'],
  ['钥匙', '钥匙放桌上'],
  ['牛奶', '早餐喝牛奶'],
  ['火锅', '想吃火锅'],
  ['爬山', '周末去爬山'],
  ['迟到', '今天迟到了'],
  ['工资', '工资到账'],
  ['猫粮', '买猫粮'],
  ['酒店', '订酒店'],
  ['雨衣', '带雨衣'],
  ['同事', '同事请假'],
  ['生日礼物', '准备生日礼物'],
]
try {
  const ids = []
  for (const [gist, text] of fixtures) {
    const r = m.memory.remember({ text, gist, salience: 0.9, sensitivity: 'normal' })
    assert(r.ok, JSON.stringify(r))
    ids.push(r.data?.id ?? r.data?.data?.id)
  }
  const cases = fixtures.map(([q], i) => ({ query: q, expected: [ids[i]] }))
  const report = runRetrievalBench(m, { cases, k: 5 })
  assert(report.cases === 30, JSON.stringify(report))
  assert(report.recallAtK >= 0.8, JSON.stringify(report))
  assert(report.mrr >= 0.6, JSON.stringify(report))
  assert(report.falsePositiveRate <= 0.6, JSON.stringify(report))
  assert(report.betaZero === true || report.vectorEnabled === true, JSON.stringify({ betaZero: report.betaZero }))
  pass += 1; console.log('- ✅ BENCH-2 30 样本 recall/MRR/误召回')
} catch (e) { fail += 1; console.log('- ❌ BENCH-2：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
