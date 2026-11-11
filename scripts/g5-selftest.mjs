#!/usr/bin/env node
/**
 * G5 闸门自测（`scripts/g5-selftest.mjs`）
 * 人类要求：G5 本身必须被测试 —— 用人为植入的错误验证它能拦截。
 * 生成 5 份带缺陷草案 + 1 份正确对照，逐个跑 draft-selfcheck.mjs，断言"该红的必红、该绿的必绿"。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(import.meta.dirname, '..')
const TMP = path.resolve(ROOT, '_g5test')
fs.mkdirSync(TMP, { recursive: true })

const BT = String.fromCharCode(96)
const q = (s) => BT + s + BT
const fence = BT.repeat(3)

const ASSERTS = [
  '| 声明 | 值 | 禁止 |',
  '|---|---|---|',
  "| K1-01 | must=[true] | must_not=无 |",
  "| K2-01 | must=[false] | must_not=无 |",
  "| K2-02 | must=[false] | must_not=无 |",
  "| K2-03 | must=[false] | must_not=[true] |",
  "| K2-05 | must=[false] | must_not=[true] |",
  "| K2-06 | must=[false] | must_not=[true] |",
  "| K3-02 | must=[false] | must_not=无 |",
  "| K4-01 | must=[false] | must_not=无 |",
  "| K4-02 | must=[true] | must_not=无 |",
  "| K7-01 | must=[false] | must_not=[true] |",
].join('\n')

const SCOPE_MISSING = "```path_scope\ninputs.time.memoryWindow.interval_constructible: 全部\n```"
const SCOPE_UNKNOWN = "```path_scope\ninputs.claimScope.window.raw_text: K1-01,K9-99\n```"
const SCOPE = "```path_scope\ninputs.claimScope.window.raw_text: 全部\n```"

const SUM = '```sum_scope\n分区: 11 + 4 + 15 = 30\n```'

const CC_SRC = `${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}`

const CC_OK = `${fence}candidate_counts
K7-01: 3
K2-01: 3
K4-01: 3
K2-03: 2
K2-05: 2
${fence}`

const CASES = [
  {
    file: 'bad1-arith.md',
    why: '算术：11+3+15 写成 =30',
    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 15 |\n\n合计 11 + 3 + 15 = 30\n\n${CC_OK}\n\n${CC_SRC}\n` + ASSERTS,
    expectRed: ['G5-3'],
  },
  {
    file: 'bad2-assert.md',
    why: '断言：K2-01 夹具为 must=[false]，草案写 [true]',
    body: `| K2-01 | must=[true] | false |\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad3-path.md',
    why: '字段路径：inputs.time.claimWindow.raw_text 不存在',
    body: `草案读取 ${q('inputs.time.claimWindow.raw_text')} 作为 A 侧表达式来源。\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-5'],
  },
  {
    file: 'bad4-numeric.md',
    why: '数字：K7-01 实际 3 个候选，草案 candidate_counts 写 2',
    body: `| ${q('K7-01')} | 2 | false |\n\n${fence}candidate_counts\nK7-01: 2\n${fence}\n` + ASSERTS,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad5-source.md',
    why: '条文来源：声称逐字采用但片段是伪造的',
    body: `本版逐字采用审查者的条文 ${q('候选存在性不等于归一化成功，此处为伪造片段')} 并已生效。\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-1'],
    source: 'upstream-real.txt',
  },
  {
    file: 'bad6-missing-assert.md',
    why: 'D-5-2：夹具要求 must.normalized，草案完全不写断言 → G5-4 必须红',
    body: `# 空草案（无任何断言行）\n\n${CC_OK}\n`,
    expectRed: ['G5-4'],
  },

  {
    file: 'bad7-missing-id.md',
    why: 'G5-2：必需 ID 缺失（只写 K7-01）→ 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\n${fence}\n` + `\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad8-dup-id.md',
    why: 'G5-2：同一 ID 重复 → 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\nK7-01: 3\n${fence}\n\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad9-unknown-id.md',
    why: 'G5-2：未知 ID（K9-99）→ 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\nK9-99: 1\n${fence}\n\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad10-no-source.md',
    why: 'G5-2：有数字块但无来源命令块 → 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\n${fence}\n`,
    expectRed: ['G5-2'],
  },

  {
    file: 'bad11-missing-mustnot.md',
    why: 'G5-4：夹具要求 must_not.normalized，草案未声明该列 → 必须红',
    body: `| K2-06 | must=[false] |\n| K7-01 | must=[false] |\n| K2-03 | must=[false] |\n| K2-05 | must=[false] |\n` + CC_OK,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad12-dup-row.md',
    why: 'G5-4：同一 case 重复声明 → 必须红',
    body: ASSERTS + '\n| K2-01 | must=[false] | must_not=无 |\n' + CC_OK,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad13-self-contradict.md',
    why: 'G5-4：must 与 must_not 同时为 false（自相矛盾）→ 必须红',
    body: ASSERTS.replace('| K2-06 | must=[false] | must_not=[true] |', '| K2-06 | must=[false] | must_not=[false] |') + CC_OK,
    expectRed: ['G5-4'],
  },

  {
    file: 'bad14-no-sum.md',
    why: 'G5-3：草案无任何求和式 → 必须红（不得以删除求和式绕过）',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC,
    expectRed: ['G5-3'],
    noSum: true,
  },

  {
    file: 'bad15-no-locator.md',
    why: 'G5-1：逐字采用但缺 @L 行号定位 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} 并已生效。\n`,
    expectRed: ['G5-1'],
    source: 'upstream-g51.txt',
  },
  {
    file: 'bad16-wrong-locator.md',
    why: 'G5-1：@L 行号指到不含该片段的行 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} @L1。\n`,
    expectRed: ['G5-1'],
    source: 'upstream-g51.txt',
  },
  {
    file: 'good-locator.md',
    why: 'G5-1 正例：@L2 命中该片段 → 必须绿',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} @L2。\n`,
    expectRed: [],
    source: 'upstream-g51.txt',
  },
  {
    file: 'bad17-scope-all-missing.md',
    why: 'G5-5：声明"全部"但该路径并非全部 case 都有 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.time.memoryWindow.interval_constructible') + ' 作为输入。\n\n' + SCOPE_MISSING + '\n',
    expectRed: ['G5-5'],
  },
  {
    file: 'bad18-scope-unknown-case.md',
    why: 'G5-5：path_scope 范围内含不存在的 case → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n' + SCOPE_UNKNOWN + '\n',
    expectRed: ['G5-5'],
  },  {
    file: 'bad19-single-wrong-must.md',
    why: 'G5-4：唯一一条 must 值错误（无重复行干扰）→ 必须红',
    body: ASSERTS.split('\n').map((l) => (l.startsWith('| K1-01 |') ? '| K1-01 | must=[false] | must_not=无 |' : l)).join('\n') + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad20-short-frag.md',
    why: 'G5-1：片段过短（<20）也必须被识别并判红，不得因长度限制绕过',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n本版逐字采用条文 ' + q('短片段') + ' @L1。\n',
    expectRed: ['G5-1'],
  },
  {
    file: 'bad21-long-frag.md',
    why: 'G5-1：片段过长（>300）也必须被识别并判红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n本版逐字采用条文 ' + q('x'.repeat(320)) + ' @L1。\n',
    expectRed: ['G5-1'],
  },
  {
    file: 'bad22-dup-scope-path.md',
    why: 'G5-5：path_scope 同一路径重复声明 → 必须红（不接受静默覆盖）',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n```path_scope\ninputs.claimScope.window.raw_text: 全部\ninputs.claimScope.window.raw_text: K1-01\n```\n',
    expectRed: ['G5-5'],
  },
  {
    file: 'bad23-dup-case-in-scope.md',
    why: 'G5-5：范围列表内 case 重复 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n```path_scope\ninputs.claimScope.window.raw_text: K1-01,K1-01\n```\n',
    expectRed: ['G5-5'],
  },
  {
    file: 'bad24-extra-scope.md',
    why: 'G5-5：path_scope 声明了草案未引用的多余路径 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n```path_scope\ninputs.claimScope.window.raw_text: 全部\ninputs.time.memoryWindow: 全部\n```\n',
    expectRed: ['G5-5'],
  },

  {
    file: 'bad25-dup-path-ref.md',
    why: 'G5-5：同一字段路径被引用两次 → 必须红（不允许靠去重集合掩盖）',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源，另处再次引用 ' + q('inputs.claimScope.window.raw_text') + '。\n\n' + SCOPE + '\n',
    expectRed: ['G5-5'],
  },

  {
    file: 'bad26-unbound-body-sum.md',
    why: 'G5-3：正文另有未绑定的正确求和式（1 + 1 = 2）→ 必须红（无关正确式不得掩护）',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n另：1 + 1 = 2。\n',
    expectRed: ['G5-3'],
  },
  {
    file: 'bad27-scope-bad-arith.md',
    why: 'G5-3：sum_scope 内算术不成立 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + '```sum_scope\n分区: 11 + 4 + 15 = 31\n```' + '\n',
    expectRed: ['G5-3'],
    noSum: true,
  },
  {
    file: 'bad28-empty-scope.md',
    why: 'G5-3：sum_scope 块为空 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + '```sum_scope\n```' + '\n',
    expectRed: ['G5-3'],
    noSum: true,
  },

  {
    file: 'good.md',
    why: '对照组：全部正确',
    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 16 |\n\n合计 11 + 3 + 16 = 30\n\n` + '```sum_scope\n分区: 11 + 3 + 16 = 30\n```' + `\n\n| ${q('K7-01')} | 3 | false |\n\n读取 ${q('inputs.claimScope.window.raw_text')} 作为 A 侧来源。\n\n${ASSERTS}\n\n${CC_OK}\n\n${CC_SRC}\n`, 
    expectRed: [],
  },
]

fs.writeFileSync(path.join(TMP, 'upstream-real.txt'), '真实的审查者条文：归一化成功不等于候选存在。', 'utf8')
fs.writeFileSync(path.join(TMP, 'upstream-g51.txt'), "第1行：无关内容\n第2行：归一化成功不等于候选存在，此处为上游真实条文\n第3行：无关内容", 'utf8')

let failed = 0
console.log('\nG5 闸门自测（人为植入错误，验证能否拦截）\n')
for (const c of CASES) {
  const p = path.join(TMP, c.file)
  let _body = c.body
  // 未提供断言行的用例统一补 ASSERTS（bad6 例外：它本身就要"无断言"）
  if (c.file !== 'bad6-missing-assert.md' && !_body.includes('must=[')) _body += '\n\n' + ASSERTS
  // 未提供来源块的用例统一补 CC_SRC（bad10 例外：它本身就要"缺来源"）
  if (c.file !== 'bad10-no-source.md' && !_body.includes('candidate_counts_source')) _body += '\n\n' + CC_SRC
  // 未出现求和式的用例统一补一条成立的求和式（bad1 例外：它本身要错）
  if (!c.noSum && c.file !== 'bad1-arith.md' && !/\d+\s*\+\s*\d+\s*=\s*\d+/.test(_body)) _body += '\n\n' + SUM
  // 未声明 path_scope 且提到该路径的用例统一补 SCOPE（bad3/bad17/bad18 例外）
  if (!['bad3-path.md', 'bad17-scope-all-missing.md', 'bad18-scope-unknown-case.md'].includes(c.file) && _body.includes('inputs.claimScope.window.raw_text') && !_body.includes('path_scope')) _body += '\n\n' + SCOPE
  fs.writeFileSync(p, _body, 'utf8')
  let exit = 0
  let out = ''
  try {
    const extra = c.source ? ['--source=' + path.join(TMP, c.source)] : []
    out = execFileSync('node', [path.resolve(ROOT, 'scripts/draft-selfcheck.mjs'), p, ...extra], { encoding: 'utf8', cwd: ROOT })
  } catch (e) {
    exit = e.status ?? 1
    out = String(e.stdout ?? '') + String(e.stderr ?? '')
  }
  const red = [...new Set([...out.matchAll(/❌\s+(G5-\d)/g)].map((m) => m[1]))]
  const okExit = c.expectRed.length ? exit === 1 : exit === 0
  const okIds = red.length === c.expectRed.length && c.expectRed.every((id) => red.includes(id))  // D-5-1：精确集合匹配，不允许多余红项
  const ok = okExit && okIds
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${c.file}  exit=${exit}  红项=[${red.join(',')}]  期望=[${c.expectRed.join(',')}]`)
  console.log(`     ${c.why}`)
}
console.log(`\n合计 ${CASES.length}：符合预期 ${CASES.length - failed} / 不符 ${failed}`)
// Q4 收口：无论成功/失败都清理临时目录（含异常中断路径）
fs.rmSync(TMP, { recursive: true, force: true })
console.log(`临时目录 ${path.basename(TMP)} 已清理`)
if (failed) { console.log('\n【G5 闸门自测失败】闸门不可信，不得依赖它出稿。\n'); process.exit(1) }
console.log('\nG5 闸门自测通过：该拦的拦住，该放的放行。\n')
