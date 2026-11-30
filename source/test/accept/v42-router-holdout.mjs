#!/usr/bin/env node
/**
 * v42-23 验收：路由器 holdout 收益计算（选中集 precision / recall / 总分变化）。
 * 纯离线数学：给定 baseline 与 routed 两批结果 → 指标；缺题/非数值直接失败，不按 0 补齐。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { evaluateRouterBenefit, routerBenefitMarkdown, selectionFromRows } from '../../lib/eval/holdout.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v42-ho-'))

let pass = 0
let fail = 0
const check = async (name, fn) => {
  try {
    await fn()
    pass += 1
    console.log(`- ✅ ${name}`)
  } catch (error) {
    fail += 1
    console.log(`- ❌ ${name}：${error.message}`)
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }

const baseline = [
  { id: 'a', score: 10, max: 20 },
  { id: 'b', score: 5, max: 20 },
  { id: 'c', score: 8, max: 20 },
  { id: 'd', score: 50, max: 100 },
]
const routed = [
  { id: 'a', score: 12, max: 20, policy: 'emotion_naming' },
  { id: 'b', score: 5, max: 20, policy: 'normal' },
  { id: 'c', score: 9, max: 20, policy: 'normal' },
  { id: 'd', score: 40, max: 100, policy: 'normal' },
]

const run = (args) => {
  try { return { code: 0, out: String(execFileSync(process.execPath, args, { cwd: repo, encoding: 'utf8', timeout: 60_000 })) } } catch (error) { return { code: error.status ?? 1, out: String(error.stdout ?? ''), err: String(error.stderr ?? '') } }
}

await check('HO42-1 precision / recall / 总分变化（手算可核对）', () => {
  const r = evaluateRouterBenefit({ baseline, routed })
  assert(r.ok === true, JSON.stringify(r))
  assert(r.total === 4 && r.selected === 1, JSON.stringify({ total: r.total, selected: r.selected }))
  assert(r.precision === 1, `precision=${r.precision}`)
  assert(r.recall === 0.5, `recall=${r.recall}（变好的是 a、c，选中只有 a）`)
  assert(r.harmRate === 0, `harmRate=${r.harmRate}`)
  assert(r.selectedDelta === 2 && r.unselectedDelta === -9, JSON.stringify({ s: r.selectedDelta, u: r.unselectedDelta }))
  assert(r.score.baseline === 73 && r.score.routed === 66 && r.score.delta === -7, JSON.stringify(r.score))
  assert(r.score.baselineMax === 160 && r.score.routedMax === 160, JSON.stringify(r.score))
  assert(r.score.baselineRatio === 0.4562 && r.score.routedRatio === 0.4125, JSON.stringify(r.score))
  assert(r.score.deltaRatio === -0.0437 && r.score.percent === -9.59, JSON.stringify(r.score))
  assert(r.improved === 2 && r.worsened === 1 && r.unchanged === 1, JSON.stringify({ i: r.improved, w: r.worsened, u: r.unchanged }))
  assert(r.improvedButNotSelected.join(',') === 'c', JSON.stringify(r.improvedButNotSelected))
})

await check('HO42-2 选中集可从 label / selected / 显式 id 推断', () => {
  const labeled = routed.map((x) => (x.id === 'd' ? { ...x, label: 'emotion_naming' } : { ...x, label: 'normal' }))
  const byLabel = evaluateRouterBenefit({ baseline, routed: labeled })
  assert(byLabel.selected === 1 && byLabel.selectedButWorse.join(',') === 'd', JSON.stringify(byLabel))
  const byFlag = evaluateRouterBenefit({ baseline, routed: routed.map((x) => ({ ...x, selected: x.id === 'b' })) })
  assert(byFlag.selected === 1 && byFlag.precision === 0, JSON.stringify(byFlag))
  const explicit = evaluateRouterBenefit({ baseline, routed, selectedIds: ['a', 'c'] })
  assert(explicit.selected === 2 && explicit.precision === 1 && explicit.recall === 1, JSON.stringify(explicit))
  assert(selectionFromRows(routed).selectedIds.join(',') === 'a', JSON.stringify(selectionFromRows(routed)))
})

await check('HO42-3 未选中：precision 为 null 而不是 0', () => {
  const none = routed.map((x) => ({ ...x, policy: 'normal' }))
  const r = evaluateRouterBenefit({ baseline, routed: none })
  assert(r.selected === 0 && r.precision === null && r.harmRate === null, JSON.stringify(r))
  assert(r.recall === 0, '有变好但一个没选中 → recall 0')
  assert(r.selectedDelta === 0 && r.unselectedDelta === -7, JSON.stringify({ s: r.selectedDelta, u: r.unselectedDelta }))
})

await check('HO42-4 缺题 / 非数值：直接失败，不做 0 分补齐', () => {
  const missing = evaluateRouterBenefit({ baseline, routed: routed.slice(1) })
  assert(missing.ok === false && missing.reason === 'id_mismatch', JSON.stringify(missing))
  assert(missing.missingInRouted.join(',') === 'a', JSON.stringify(missing.missingInRouted))
  const extra = evaluateRouterBenefit({ baseline, routed: [...routed, { id: 'z', score: 1 }] })
  assert(extra.ok === false && extra.extraInRouted.join(',') === 'z', JSON.stringify(extra))
  const errored = evaluateRouterBenefit({ baseline, routed: routed.map((x) => (x.id === 'a' ? { id: 'a', error: 'timeout' } : x)) })
  assert(errored.ok === false && errored.reason === 'routed_invalid_rows', JSON.stringify(errored))
  assert(errored.invalid[0].reason === 'error:timeout', JSON.stringify(errored.invalid))
  const nan = evaluateRouterBenefit({ baseline, routed: routed.map((x) => (x.id === 'b' ? { id: 'b', score: 'x' } : x)) })
  assert(nan.ok === false && nan.invalid.some((x) => x.reason === 'score_not_finite'), JSON.stringify(nan))
  const empty = evaluateRouterBenefit({})
  assert(empty.ok === false && empty.reason === 'baseline_missing_input', JSON.stringify(empty))
})

await check('HO42-5 满分口径：有一边缺 max 时比例一律 null', () => {
  const r = evaluateRouterBenefit({ baseline: [{ id: 'a', score: 1 }], routed: [{ id: 'a', score: 2, max: 3 }] })
  assert(r.ok === true && r.score.baselineMax === null && r.score.baselineRatio === null && r.score.routedRatio === null, JSON.stringify(r.score))
  const partial = evaluateRouterBenefit({ baseline: [{ id: 'a', score: 1, max: 2 }, { id: 'b', score: 1 }], routed: [{ id: 'a', score: 2, max: 2 }, { id: 'b', score: 1, max: 2 }] })
  assert(partial.score.baselineMax === null, '任一题缺 max 就不能报总比例')
})

await check('HO42-6 明细分与 markdown', () => {
  const r = evaluateRouterBenefit({ baseline, routed, selectedIds: ['a', 'c'] })
  const a = r.items.find((x) => x.id === 'a')
  assert(a.baseline === 10 && a.routed === 12 && a.delta === 2 && a.selected === true, JSON.stringify(a))
  const md = routerBenefitMarkdown(r)
  assert(md.includes('precision') && md.includes('| 题 |') && md.includes('不代表 HeartBench 296 全量'), md.slice(0, 200))
  assert(routerBenefitMarkdown({ ok: false, reason: 'x' }).includes('计算失败'), '失败也要有可读报告')
})

await check('HO42-7 CLI：--json 输出与失败退出码', () => {
  const bFile = path.join(tmp, 'baseline.json')
  const rFile = path.join(tmp, 'routed.json')
  fs.writeFileSync(bFile, JSON.stringify(baseline))
  fs.writeFileSync(rFile, JSON.stringify(routed))
  const ok = run(['scripts/eval-router-holdout.mjs', '--baseline', bFile, '--routed', rFile, '--json'])
  assert(ok.code === 0, `应退出 0：${(ok.out + (ok.err ?? '')).slice(-200)}`)
  const parsed = JSON.parse(ok.out)
  assert(parsed.ok === true && parsed.precision === 1 && parsed.score.delta === -7, JSON.stringify({ precision: parsed.precision, delta: parsed.score.delta }))

  const md = run(['scripts/eval-router-holdout.mjs', '--baseline', bFile, '--routed', rFile])
  assert(md.code === 0 && md.out.includes('# 路由器 holdout 收益'), (md.out + (md.err ?? '')).slice(0, 200))

  const brokenFile = path.join(tmp, 'broken.json')
  fs.writeFileSync(brokenFile, JSON.stringify(routed.slice(1)))
  const bad = run(['scripts/eval-router-holdout.mjs', '--baseline', bFile, '--routed', brokenFile, '--json'])
  assert(bad.code === 1, `缺题应退出 1，实际 ${bad.code}`)
  assert(JSON.parse(bad.out).reason === 'id_mismatch', bad.out.slice(0, 200))
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
