#!/usr/bin/env node
/**
 * 评测设施验收（EV 系列，D-046）：对账 CI / 契约 CI / 发布门三态。
 *
 * 用法：node test/accept/eval-ci.mjs
 * 退出码：0 全过；1 有失败。
 */

import { execFileSync } from 'node:child_process'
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
    const out = execFileSync(process.execPath, args, { cwd: repo, encoding: 'utf8', timeout: 180_000 })
    return { code: 0, out, err: '' }
  } catch (error) {
    return { code: error.status ?? 1, out: String(error.stdout ?? ''), err: String(error.stderr ?? '') }
  }
}

await check('EV-1', '对账 CI：文档数字与代码一致', async () => {
  const r = run(['scripts/check-docs.mjs', '--json'])
  assert(r.code === 0, `对账 CI 应通过，实际退出码 ${r.code}。输出尾部：${(r.out + r.err).slice(-200)}`)
  const j = JSON.parse(r.out)
  assert(j.ok === true, 'JSON 结论应为 ok')
  assert(j.rows.length >= 15, `检查项应 ≥15，实际 ${j.rows.length}`)
  return `${j.rows.length} 项对账全过`
})

await check('EV-2', '契约 CI：方法面与信封一致', async () => {
  const r = run(['scripts/check-contract.mjs', '--json'])
  assert(r.code === 0, `契约 CI 应通过，实际退出码 ${r.code}：${(r.out + r.err).slice(-200)}`)
  const j = JSON.parse(r.out)
  assert(j.ok === true, 'JSON 结论应为 ok')
  return `${j.rows.length} 项契约全过`
})

await check('EV-3', '发布门 P0：甲组全过，乙组缺基线记 blocked（不伪造）', async () => {
  const r = run(['scripts/eval-gates.mjs', '--stage', 'P0', '--json'])
  assert(r.code === 0, `P0 应放行，实际退出码 ${r.code}`)
  const j = JSON.parse(r.out)
  assert(j.counts.fail === 0, '不应有 fail')
  assert(j.counts.blocked >= 5, `缺基线的指标应标 blocked，实际 ${j.counts.blocked}`)
  const metrics = j.rows.filter((x) => x.group === '乙组' && x.status === 'pass')
  assert(metrics.length >= 3, '至少三项可测指标应实测通过')
  return `pass ${j.counts.pass} / blocked ${j.counts.blocked}（无 fail）`
})

await check('EV-4', '发布门 P1：blocked 会阻断发布（退出码 1）', async () => {
  const r = run(['scripts/eval-gates.mjs', '--stage', 'P1', '--json'])
  assert(r.code === 1, `P1 有 blocked 应阻断，实际退出码 ${r.code}`)
  const j = JSON.parse(r.out)
  assert(j.counts.blocked > 0, '应有 blocked')
  return `blocked ${j.counts.blocked} → 阻断（退出码 1）`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 评测设施验收（D-046）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
