#!/usr/bin/env node
/**
 * preflight-checks 纯函数单测（PF-13）
 * 每组：正例（必须绿） / 反例（必须红且原因子串命中） / 不误伤（合法场景必须仍绿）
 */
import { checkSelfTest, checkG5Summary, checkPack, checkPackFields } from './preflight-checks.mjs'

const cases = []
const T = (name, fn, wantOk, wantReason) => cases.push({ name, fn, wantOk, wantReason })

// ── checkSelfTest
T('P1 正常 合计式（绿）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 7：PASS 7 / FAIL 0', allowResultForm: false }), true, null)
T('P1 正常 结果式 + 已登记（绿）', () => checkSelfTest({ rel: 'scripts/audit-screen-selftest.mjs', code: 0, out: '临时目录已清理；结果：PASS', allowResultForm: true }), true, null)
T('P1 合计式 + 结果式一致（绿，不误伤）', () => checkSelfTest({ rel: 'b.mjs', code: 0, out: '合计 7：PASS 7 / FAIL 0\n临时目录已清理；结果：PASS', allowResultForm: false }), true, null)
T('P1 合计式 + 结果式矛盾（红）', () => checkSelfTest({ rel: 'b.mjs', code: 0, out: '合计 2：PASS 2 / FAIL 0\n结果：FAIL', allowResultForm: false }), false, '互相矛盾')
T('P1 无汇总行（红）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: 'done', allowResultForm: false }), false, '无汇总行')
T('P1 PASS 数缺失（红）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 0：FAIL 0', allowResultForm: false }), false, 'PASS 数')
T('P1 PASS+FAIL≠总数（红）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 5：PASS 2 / FAIL 0', allowResultForm: false }), false, 'PASS+FAIL≠总数')
T('P1 字段重复（红）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 2：PASS 2 / FAIL 0 / FAIL 0', allowResultForm: false }), false, '重复')
T('P1 结果式未登记（红）', () => checkSelfTest({ rel: 'x.mjs', code: 0, out: '结果：PASS', allowResultForm: false }), false, '未登记')
T('P1 exit≠0（红）', () => checkSelfTest({ rel: 'a.mjs', code: 1, out: '合计 2：PASS 2 / FAIL 0', allowResultForm: false }), false, 'exit=1')
T('P1 混合协议结果行带尾巴（红，PF-09）', () => checkSelfTest({ rel: 'scripts/audit-screen-selftest.mjs', code: 0, out: '合计 2：PASS 2 / FAIL 0\n临时目录已清理；结果：PASS 但还有异常信息', allowResultForm: true }), false, '格式不严格')
T('P1 PASS 与"符合预期"同现（红，PF-10）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 7：PASS 7 / 符合预期 7 / FAIL 0', allowResultForm: false }), false, 'PASS 语义字段重复')

// ── checkG5Summary
T('P2 正常（绿）', () => checkG5Summary({ code: 0, out: '合计 5：绿 5 / 红 0' }), true, null)
T('P2 缺绿项（红）', () => checkG5Summary({ code: 0, out: '合计 5：红 0' }), false, '绿 缺失')
T('P2 绿+红≠总数（红）', () => checkG5Summary({ code: 0, out: '合计 5：绿 2 / 红 0' }), false, '绿+红≠总数')
T('P2 总数0（红）', () => checkG5Summary({ code: 0, out: '合计 0：绿 0 / 红 0' }), false, '总数')
T('P2 红项非0（红）', () => checkG5Summary({ code: 0, out: '合计 5：绿 4 / 红 1' }), false, '红项')
T('P2 红字段重复（红）', () => checkG5Summary({ code: 0, out: '合计 5：绿 5 / 红 0 / 红 9' }), false, '重复')
T('P2 两条汇总（红）', () => checkG5Summary({ code: 0, out: '合计 5：绿 5 / 红 0\n合计 5：绿 5 / 红 0' }), false, '须唯一')
T('P2 格式不严格（红）', () => checkG5Summary({ code: 0, out: '合计5：绿5 / 红0' }), false, '格式不严格')

// ── checkPack
T('P3 正常（绿）', () => checkPack({ genCode: 0, exists: true, text: '## 一、仓库状态\n## 三、测试与判据类', requiredSections: ['## 一、仓库状态'] }), true, null)
T('P3 生成器非零（红）', () => checkPack({ genCode: 3, exists: true, text: 'x' }), false, '生成器退出码')
T('P3 无产物（红）', () => checkPack({ genCode: 0, exists: false, text: '' }), false, '产物不存在')
T('P3 空产物（红）', () => checkPack({ genCode: 0, exists: true, text: '   ' }), false, '产物为空')
T('P3 缺结构（红）', () => checkPack({ genCode: 0, exists: true, text: 'x', requiredSections: ['## 一、仓库状态'] }), false, '缺必需结构')
T('P3 异常串（红）', () => checkPack({ genCode: 0, exists: true, text: '[object Object]' }), false, '异常串')

// ── checkPackFields
const F = [
  { key: 'git_status', re: /^git_status: (.+)$/gm, allow: ['clean', 'dirty', 'unknown'] },
]
T('P5 正常（绿）', () => checkPackFields({ text: 'git_status: clean', fields: F }), true, null)
T('P5 缺失（红）', () => checkPackFields({ text: 'x', fields: F }), false, '缺失')
T('P5 重复（红）', () => checkPackFields({ text: 'git_status: clean\ngit_status: dirty', fields: F }), false, '重复')
T('P5 非法枚举（红）', () => checkPackFields({ text: 'git_status: maybe', fields: F }), false, '非合法枚举')

let failed = 0
console.log('\npreflight-checks 纯函数单测（PF-13）\n')
for (const c of cases) {
  const r = c.fn()
  const okOk = r.ok === c.wantOk
  const okReason = c.wantReason === null ? true : r.reasons.some((x) => x.includes(c.wantReason))
  const ok = okOk && okReason
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${c.name}  期望ok=${c.wantOk} 实际=${r.ok}${c.wantReason ? ` 原因含"${c.wantReason}"=${okReason}` : ''}`)
  if (!ok) console.log(`     reasons=${JSON.stringify(r.reasons)}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
