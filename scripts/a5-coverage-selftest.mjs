#!/usr/bin/env node
/**
 * P2：W7 覆盖声明可执行化校验
 * 断言 `a5-recompute.mjs --coverage` 的可执行声明与实际一致：
 *  1) 5 个必需 case 都在声明里；
 *  2) 每个 case 的被计入侧确实是 W7 双钟点（units 长度 2，类型 W7-hour-pair）；
 *  3) 未实现族被显式列出（不是靠注释）；
 *  4) 声明里不得出现"声称已实现但实际不是 W7"的条目。
 */
import { execFileSync } from 'node:child_process'

const IDS = ['K7-01', 'K2-01', 'K4-01', 'K2-03', 'K2-05']
let cov = null
try {
  cov = JSON.parse(execFileSync('node', ['scripts/a5-recompute.mjs', '--coverage'], { encoding: 'utf8' }))
} catch (e) {
  console.log('❌ 无法取得覆盖声明:', e.message)
  process.exit(1)
}

const problems = []
if (!Array.isArray(cov.rules_implemented) || !cov.rules_implemented.includes('W7')) problems.push('rules_implemented 未声明 W7')
for (const m of ['W1', 'W2', 'W5', 'W6', 'W8']) {
  if (!cov.unimplemented_families?.includes(m)) problems.push(`未显式列出未实现族 ${m}`)
}
for (const id of IDS) {
  const d = cov.counted_side_per_case?.[id]
  if (!d) { problems.push(`${id}: 声明缺该 case`); continue }
  if (d.side !== 'W7-hour-pair') problems.push(`${id}: 计入侧不是 W7 双钟点（${d.side}）`)
  if (!Array.isArray(d.units) || d.units.length !== 2) problems.push(`${id}: 计入侧单位数 ${d.units?.length} ≠ 2`)
}
const extra = Object.keys(cov.counted_side_per_case ?? {}).filter((k) => !IDS.includes(k))
if (extra.length) problems.push(`声明含未知 case: ${extra.join(',')}`)

console.log('\nW7 覆盖声明可执行校验\n')
if (problems.length) {
  for (const p of problems) console.log('❌', p)
  console.log(`\n合计 4：PASS ${4 - Math.min(problems.length, 4)} / FAIL ${Math.min(problems.length, 4)}`)
  process.exit(1)
}
console.log('✅ 5 个 case 均在声明内')
console.log('✅ 每个计入侧均为 W7 双钟点（units=2）')
console.log('✅ 未实现族 W1/W2/W5/W6/W8 已显式列出')
console.log('✅ 声明无未知 case')
console.log('\n合计 4：PASS 4 / FAIL 0\n')
