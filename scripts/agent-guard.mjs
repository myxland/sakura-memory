#!/usr/bin/env node
/**
 * agent-guard —— AGENTS.md 四条规则的机械检查器
 *
 * 用法：
 *   node scripts/agent-guard.mjs              # 检查暂存区；暂存为空时检查全部改动文件
 *   node scripts/agent-guard.mjs --all        # 忽略暂存区，检查全部受管文件
 *   MC_IMPL_AUTHORIZED=1 node scripts/...     # 声明"确有 L2 授权"，才允许改动 core/**
 *
 * 退出码：0 = 通过；1 = 有违规（不得提交）
 *
 * 规则映射（见 docs/agents/00-guardrails.md）：
 *   R2 → 设计文档不得含 js/ts 代码块            （E-05..E-08）
 *   R1 → 声称"已通过/已验证"须同文件有命令证据     （E-01..E-04）
 *   R4 → 测试/脚本不得硬编码数字 id              （E-13）
 *   R4 → 改动 core/** 需 MC_IMPL_AUTHORIZED=1   （E-18）
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const ALL = process.argv.includes('--all')

const git = (args) => {
  // core.quotepath=false：否则非 ASCII 文件名会被转义成 \xxx，正则匹配不到（E-14 同类）
  try { return execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: ROOT, encoding: 'utf8' }) }
  catch { return '' }
}

/** 待检查文件：暂存优先，其次工作区改动 + 未跟踪 */
function targetFiles() {
  const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACM']).split('\n').filter(Boolean)
  if (ALL) {
    // C-3：--all 必须真的扫描全部受管文件（此前在干净树上返回空集，等于空转）
    const tracked = git(['ls-files']).split('\n').filter(Boolean)
    const extra = git(['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)
    const managed = [...new Set([...tracked, ...extra])].filter((f) => /\.(mjs|js|json|md|sql)$/.test(f))
    return managed
  }
  if (staged.length) return staged
  const changed = git(['diff', '--name-only', '--diff-filter=ACM']).split('\n').filter(Boolean)
  const untracked = git(['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)
  return [...new Set([...changed, ...untracked])]
}

const DESIGN_DOC = /^docs\/(第一批|切片|MindCore|D-SPEC|应答|实现与设计偏差)/
const SCRIPT_LIKE = /^(scripts\/.*\.mjs|test\/.*\.mjs)$/
const JS_FENCE = /^[ \t]*```(js|javascript|mjs|ts|typescript)\b/m
const CLAIM = /(已通过|已验证|已修复|与基线一致|已实测通过)/
const EVIDENCE = /(node\s+\S+\.mjs|npm\s+(run|test)|exit\s*(code)?\s*[=:]?\s*\d)/i
const HARDCODED_ID = new RegExp('\\bid\\s*=\\s*\\d+'.replace('\\\\', '\\'))

const violations = []
const add = (rule, file, line, msg) => violations.push({ rule, file, line, msg })

const files = targetFiles()

for (const rel of files) {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) continue
  const st = fs.statSync(abs)
  if (!st.isFile() || st.size > 2 * 1024 * 1024) continue
  const text = fs.readFileSync(abs, 'utf8')

  // R2：设计文档不得含可执行代码块
  if (DESIGN_DOC.test(rel) && JS_FENCE.test(text)) {
    const ln = text.split('\n').findIndex((l) => /^[ \t]*```(js|javascript|mjs|ts|typescript)\b/.test(l)) + 1
    add('R2', rel, ln, '设计文档含 js/ts 代码块：契约只写"必须满足什么 + 怎么算通过"，代码须进真实源文件并配测试')
  }

  // R1：声称已通过的文档，同文件必须有命令/输出证据
  if (/^docs\/.*\.md$/.test(rel) && CLAIM.test(text) && !EVIDENCE.test(text)) {
    const ln = text.split('\n').findIndex((l) => CLAIM.test(l)) + 1
    add('R1', rel, ln, '出现"已通过/已验证"等结论，但同文件没有命令/输出/退出码证据')
  }

  // R4/E-13：脚本与测试禁止硬编码数字 id
  if (SCRIPT_LIKE.test(rel)) {
    text.split('\n').forEach((l, i) => {
      if (HARDCODED_ID.test(l)) add('R4/E-13', rel, i + 1, '硬编码数字 id（自增后失效会导致断言空跑）：改用 MIN(id)/MAX(id)/ORDER BY 动态取')
    })
  }
}

// R4/E-18：改动 core/** 需显式授权声明
const coreTouched = files.filter((f) => f.startsWith('core/'))
if (coreTouched.length && process.env.MC_IMPL_AUTHORIZED !== '1') {
  add('R4/E-18', coreTouched[0], 0, `本次改动涉及 core/ 共 ${coreTouched.length} 个文件，但没有 MC_IMPL_AUTHORIZED=1（实施须有明文 L2 授权）`)
}

// 输出
const scope = files.length ? `${files.length} 个文件` : '无改动文件'

// R5：契约内枚举与用例的交叉一致性（E-22：同一文档内规则与用例互相矛盾）
// 只在 1A 契约现存时检查，避免影响其它文件
const CONTRACT = 'docs/第一批-1A受控实施契约.md'
if (fs.existsSync(path.join(ROOT, CONTRACT))) {
  const text = fs.readFileSync(path.join(ROOT, CONTRACT), 'utf8')
  const enumBlock = text.match(/`reason` 枚举\*\*只有四个\*\*[\s\S]*?(?=\n\n)/)
  const enums = new Set([...text.matchAll(/\|\s*\d\s*\|\s*`([a-z_]+)`\s*\|/g)].map((m) => m[1]))
  const cases = text.match(/^\| A\d+ \|.*$/gm) ?? []
  // 只把"像 reason 的 token"纳入比较：排除字段名/状态名等非 reason 标识
  const IGNORE = new Set(['prev_hash', 'prev_id', 'self_hash', 'mc_chain', 'detail', 'state', 'duplicate', 'runtime', 'health'])
  const candidates = new Set()
  for (const line of cases) {
    for (const m of line.matchAll(/`([a-z]+_[a-z_]+)`/g)) if (!IGNORE.has(m[1])) candidates.add(m[1])
  }
  const used = candidates
  const unknown = [...used].filter((u) => !enums.has(u))
  const unusedEnum = [...enums].filter((e) => !used.has(e))
  if (enums.size && unknown.length) {
    violations.push({ rule: 'R5/E-22', file: CONTRACT, line: 0, msg: `用例使用了未在 §4.5.1 定义的 reason：${unknown.join(', ')}` })
  }
  if (enums.size && unusedEnum.length) {
    violations.push({ rule: 'R5/E-22', file: CONTRACT, line: 0, msg: `reason 枚举值无对应用例：${unusedEnum.join(', ')}` })
  }
}

if (!violations.length) {
  console.log(`agent-guard: PASS（${scope}）`)
  process.exit(0)
}
console.log(`agent-guard: FAIL —— ${violations.length} 项违规（${scope}）\n`)
for (const v of violations) {
  console.log(`  [${v.rule}] ${v.file}${v.line ? ':' + v.line : ''}`)
  console.log(`      ${v.msg}`)
}
console.log('\n修正后再提交。规则来源：AGENTS.md / docs/agents/00-guardrails.md')
process.exit(1)
