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
  if (staged.length && !ALL) return staged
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
const coreTouched = files.filter((f) => f.startsWith('core/') && !f.startsWith('core/mindcore/'))
if (coreTouched.length && process.env.MC_IMPL_AUTHORIZED !== '1') {
  add('R4/E-18', coreTouched[0], 0, `本次改动涉及 core/ 共 ${coreTouched.length} 个文件，但没有 MC_IMPL_AUTHORIZED=1（实施须有明文 L2 授权）`)
}

// 输出
const scope = files.length ? `${files.length} 个文件` : '无改动文件'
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
