#!/usr/bin/env node
/**
 * v42 路由器 holdout 收益验证：读同一批题的 baseline / routed 结果，算选中集 precision/recall 与总分变化。
 *
 * 用法：
 *   node scripts/eval-router-holdout.mjs --baseline base.json --routed routed.json [--selected ids.json] [--out report.md] [--json]
 *
 * 文件格式：JSON 数组、`{items:[...]}`、或 `{id: {score,max}}`；也可以是每行一题的 JSONL。
 * 缺题 / 分数非有限数 → 直接失败（退出码 1），不做 0 分补齐。
 */
import fs from 'node:fs'
import { evaluateRouterBenefit, routerBenefitMarkdown } from '../lib/eval/holdout.js'
import { makeArgv, readJsonOrJsonl } from '../lib/eval/io.js'

const args = makeArgv()
const baselinePath = args.val('baseline')
const routedPath = args.val('routed')
if (!baselinePath || !routedPath) {
  console.error('用法：node scripts/eval-router-holdout.mjs --baseline <json> --routed <json> [--selected <ids.json>] [--out report.md] [--json]')
  process.exit(2)
}

let selectedArg = null
if (args.has('selected')) {
  const s = readJsonOrJsonl(args.val('selected'))
  if (!s.ok) { console.error(`--selected 有 ${s.badLines ?? 0} 行无法解析`); process.exit(1) }
  selectedArg = s.value
}

const base = readJsonOrJsonl(baselinePath)
const routed = readJsonOrJsonl(routedPath)
if (!base.ok || !routed.ok) {
  console.error(`输入有坏行：baseline ${base.badLines ?? 0} / routed ${routed.badLines ?? 0}`)
  process.exit(1)
}

const result = evaluateRouterBenefit({ baseline: base.value, routed: routed.value, selectedIds: selectedArg })
const md = routerBenefitMarkdown(result)
if (args.val('out')) fs.writeFileSync(args.val('out'), md)
if (args.has('json')) console.log(JSON.stringify(result, null, 2))
else console.log(md)
if (!result.ok) process.exit(1)
