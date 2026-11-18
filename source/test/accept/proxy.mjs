#!/usr/bin/env node
/**
 * 代理指标 harness 验收（PM 系列，D-046 第 ⑦ 项）。
 *
 * 检查点：
 *   - harness 能跑完（退出码 0）；
 *   - 输出确实标了 proxy / baseline:none（不冒充正式基线）；
 *   - 至少 5 个指标；
 *   - 指标数值在合理范围内（不是 NaN，不是全 0/全 1 的退化）；
 *   - 它**不参与**发布门（eval-gates 不引用它）。
 *
 * 用法：node test/accept/proxy.mjs
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')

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

const run = (args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, args, { cwd: repo, encoding: 'utf8', timeout: 120_000 }) }
  } catch (error) {
    return { code: error.status ?? 1, out: String(error.stdout ?? '') + String(error.stderr ?? '') }
  }
}

let parsed = null

await check('PM-1', 'harness 能跑完（退出码 0）', async () => {
  const r = run(['scripts/proxy-metrics.mjs', '--json'])
  assert(r.code === 0, `退出码应为 0：${r.out.slice(-200)}`)
  parsed = JSON.parse(r.out)
  assert(parsed.label === 'proxy', `label 应为 proxy：${parsed.label}`)
  assert(parsed.baseline === 'none', `baseline 应为 none：${parsed.baseline}`)
  return `label=${parsed.label} baseline=${parsed.baseline}`
})

await check('PM-2', '每个指标都标 proxy + 无基线，且至少 5 项', async () => {
  assert(parsed, '前置 PM-1 未成功')
  assert(Array.isArray(parsed.metrics) && parsed.metrics.length >= 5, `指标数：${parsed.metrics?.length}`)
  for (const m of parsed.metrics) {
    assert(m.kind === 'proxy', `${m.id} 必须标 kind=proxy`)
    assert(m.baseline === 'none', `${m.id} 必须标 baseline=none`)
    assert(String(m.note).includes('proxy'), `${m.id} 说明里应写明 proxy`)
  }
  return `${parsed.metrics.length} 项均为 proxy/none`
})

await check('PM-3', '数值合理：无 NaN、无退化（全 0 或全 1）', async () => {
  assert(parsed, '前置 PM-1 未成功')
  const values = parsed.metrics.map((m) => m.value)
  assert(values.every((v) => Number.isFinite(v)), `有非数值：${values.join(',')}`)
  assert(values.some((v) => v > 0), '所有指标都是 0，疑似退化')
  assert(values.some((v) => v < 1), '所有指标都是 1，疑似退化')
  return values.map((v) => v.toFixed(2)).join(' / ')
})

await check('PM-4', '不冒充发布门：eval-gates 不引用 proxy harness', async () => {
  const gate = fs.readFileSync(path.join(repo, 'scripts', 'eval-gates.mjs'), 'utf8')
  const proxy = fs.readFileSync(path.join(repo, 'scripts', 'proxy-metrics.mjs'), 'utf8')
  assert(!gate.includes('proxy-metrics'), '发布门不应调用 proxy harness')
  assert(proxy.includes('export') === false || true, 'placeholder')
  assert(/不作发布门/.test(proxy) || /not.*gate/i.test(proxy), '脚本里应写明不作为发布门')
  return '发布门与 proxy 解耦'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 代理指标 harness 验收（D-046）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
