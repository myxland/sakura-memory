#!/usr/bin/env node
/** g5-schema 纯函数负例单测（不引入任何运行期注入点） */
import { validateRecomputeOutput } from './g5-schema.mjs'

const IDS = ['K7-01', 'K2-01', 'K4-01', 'K2-03', 'K2-05']
const side = (raw, count, cands) => ({ raw, current_normalized: null, text: raw, units: [], daypart: null, candidates: cands, count, ic: null, n1: null, n4: null, normalized: null, notes: [] })
const okCase = (id, count) => ({ case: id, A: side('x', null, ['<whole-window from W2/W1>']), B: side('y', count, ['a', 'b', 'c'].slice(0, count)), comparison: { aggregation: 'A ∧ B', value: false }, existing_assertion: null })
const GOOD = JSON.stringify(IDS.map((id, i) => okCase(id, [3, 3, 3, 2, 2][i])))

const cases = []
const T = (n, fn, wantOk, wantReason) => cases.push({ n, fn, wantOk, wantReason })

T('正常输出（绿）', () => validateRecomputeOutput(GOOD, IDS), true, null)
T('空输出（红）', () => validateRecomputeOutput('   ', IDS), false, '输出为空')
T('坏 JSON（红）', () => validateRecomputeOutput('{not json', IDS), false, '不是合法 JSON')
T('非数组（红）', () => validateRecomputeOutput('{"a":1}', IDS), false, '不是数组')
T('重复 case（红）', () => validateRecomputeOutput(JSON.stringify([...IDS.slice(0, 4).map((id) => okCase(id, 3)), okCase('K7-01', 3), okCase('K2-05', 2)]), IDS), false, '重复 case')
T('未知 case（红）', () => validateRecomputeOutput(JSON.stringify([...IDS.map((id) => okCase(id, 3)), okCase('K9-99', 3)]), IDS), false, '含未知 case')
T('缺必需 case（红）', () => validateRecomputeOutput(JSON.stringify(IDS.slice(0, 4).map((id) => okCase(id, 3))), IDS), false, '缺必需 case')
T('count 类型非法（红）', () => { const o = JSON.parse(GOOD); o[0].B.count = '3'; return validateRecomputeOutput(JSON.stringify(o), IDS) }, false, 'count 类型非法')
T('缺 count 字段（红）', () => { const o = JSON.parse(GOOD); delete o[0].A.count; return validateRecomputeOutput(JSON.stringify(o), IDS) }, false, '缺 count')
T('candidates 非数组（红）', () => { const o = JSON.parse(GOOD); o[0].B.candidates = 'abc'; return validateRecomputeOutput(JSON.stringify(o), IDS) }, false, 'candidates 非数组')
T('顶层额外字段（红）', () => { const o = JSON.parse(GOOD); o[0].extra = 1; return validateRecomputeOutput(JSON.stringify(o), IDS) }, false, '顶层含未允许字段')
T('侧内额外字段（红）', () => { const o = JSON.parse(GOOD); o[1].A.extra = 1; return validateRecomputeOutput(JSON.stringify(o), IDS) }, false, '含未允许字段')
T('case 名非法（红）', () => { const o = JSON.parse(GOOD); o[2].case = 'bad'; return validateRecomputeOutput(JSON.stringify(o), IDS) }, false, 'case 名非法')
T('占位侧不得计入 actual（绿但 actual 取真实侧）', () => { const r = validateRecomputeOutput(GOOD, IDS); return { ok: r.ok, reasons: r.actual.get('K2-05') === 2 ? [] : ['K2-05 取到占位侧'] } }, true, null)

let failed = 0
console.log('\ng5-schema 纯函数单测\n')
for (const c of cases) {
  const r = c.fn()
  const okOk = r.ok === c.wantOk
  const okReason = c.wantReason === null ? true : r.reasons.some((x) => x.includes(c.wantReason))
  const ok = okOk && okReason
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${c.n}  期望ok=${c.wantOk} 实际=${r.ok}${c.wantReason ? ` 原因含"${c.wantReason}"=${okReason}` : ''}`)
  if (!ok) console.log(`     reasons=${JSON.stringify(r.reasons)}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
