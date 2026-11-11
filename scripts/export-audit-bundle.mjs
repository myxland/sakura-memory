#!/usr/bin/env node
/**
 * 审计材料提取包（`scripts/export-audit-bundle.mjs`）
 *
 * 只读：不执行 G5、不跑测试、不改任何项目文件。
 * 输出：单个 `evidence-audit-bundle.md`（仓库快照 / 证据包 / 生成器 / 事实源与依赖闭包 /
 *       G5 体系 / 复审意见 / 错误履历 / 关键提交 / 哈希清单 / 未解析依赖）
 *
 * 三项硬约束：
 *   1) 依赖闭包**扫描源码**（import / readFileSync / readFile / JSON.parse / execFileSync），不靠文件名猜；
 *   2) 每份文件同时给 原文 + sha256 + 是否内嵌（原文与摘要分离）；
 *   3) 静态无法确定的依赖 → UNRESOLVED_DEPENDENCIES，**不得**假装已全部提取。
 *   另：敏感文件（.env / 密钥 / 凭据 / token）一律排除。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const OUT = path.join(ROOT, 'evidence-audit-bundle.md')
const MAX = 2 * 1024 * 1024
const SENSITIVE = [/\.env(\..*)?$/i, /secret/i, /credential/i, /token/i, /\.pem$/i, /\.key$/i, /id_rsa/i]
const SKIP_DIRS = new Set(['.git', 'node_modules', '.cache', 'dist', 'coverage', '_g5test'])

const collected = new Map()
const skipped = []
const unresolved = []

const git = (args) => {
  try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
  catch (e) { return `COMMAND_FAILED: ${e.message}` }
}
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const norm = (p) => p.replace(/\\/g, '/')

function addFile(rel, why = '') {
  const full = path.resolve(ROOT, rel)
  if (!full.startsWith(ROOT + path.sep)) { skipped.push({ rel, reason: '路径越界' }); return }
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) { skipped.push({ rel, reason: '文件不存在' }); return }
  if (SENSITIVE.some((re) => re.test(rel))) { skipped.push({ rel, reason: '敏感文件，按规则不提取' }); return }
  const buf = fs.readFileSync(full)
  if (buf.length > MAX) { skipped.push({ rel, reason: `超过 2MB（${buf.length}）` }); return }
  if (collected.has(norm(rel))) return
  collected.set(norm(rel), { content: buf.toString('utf8'), hash: sha256(buf), size: buf.length, why })
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, out)
    else out.push(norm(path.relative(ROOT, full)))
  }
  return out
}

// ── 1. 必需文件
const REQUIRED = [
  'docs/冻结证据包-v1.5-2026-11-11.md',
  'scripts/freeze-evidence.mjs',
]
for (const f of REQUIRED) addFile(f, 'required')

// ── 2. 依赖闭包：从生成器源码扫静态依赖
const DEP_PATTERNS = [
  /readFileSync\(\s*['"`]([^'"`)]+)['"`]/g,
  /readFile\(\s*['"`]([^'"`)]+)['"`]/g,
  /JSON\.parse\(\s*fs\.readFileSync\(\s*['"`]([^'"`)]+)['"`]/g,
  /from\s+['"`](\.{1,2}\/[^'"`]+)['"`]/g,
  /execFileSync\(\s*['"`]([^'"`]+)['"`]/g,
]
const DEP_FILES = ['scripts/freeze-evidence.mjs', 'scripts/draft-selfcheck.mjs', 'scripts/g5-selftest.mjs', 'scripts/a5-recompute.mjs']
for (const src of DEP_FILES) {
  if (!fs.existsSync(path.join(ROOT, src))) { unresolved.push({ from: src, dep: '(源文件不存在)', status: 'missing_source' }); continue }
  const text = fs.readFileSync(path.join(ROOT, src), 'utf8')
  for (const re of DEP_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const dep = m[1]
      if (dep.startsWith('node:')) continue
      if (dep.includes('${') || dep.includes('process.env') || dep.includes('ROOT')) { unresolved.push({ from: src, dep, status: 'dynamic_path' }); continue }
      const cand = dep.startsWith('.') || dep.startsWith('/') ? path.posix.join(path.posix.dirname(src), dep) : dep
      const abs = path.resolve(ROOT, cand)
      if (!fs.existsSync(abs)) { unresolved.push({ from: src, dep: cand, status: 'not_found_at_static_path' }); continue }
      if (fs.statSync(abs).isDirectory()) { unresolved.push({ from: src, dep: cand, status: 'directory_glob_cannot_be_static' }); continue }
      addFile(cand, `dependency of ${src}`)
    }
  }
}

// ── 3. 文档/历史/记录（按人类方案的模式）
const PATTERNS = [/错误履历/, /H-8-7-v7/, /H-8-7-v10/, /H-8-7-v11/, /K1-K7-A/, /状态台账/, /C4-交叉判据/, /提交纪律/]
for (const rel of walk(path.join(ROOT, 'docs'))) {
  const base = path.basename(rel)
  if (PATTERNS.some((re) => re.test(base))) addFile(rel, 'doc-pattern')
}

// ── 4. 仓库状态
const commit = git(['rev-parse', 'HEAD'])
const branch = git(['branch', '--show-current'])
const status = git(['status', '--porcelain=v1'])
const diffStat = git(['diff', '--stat'])
const untracked = git(['ls-files', '--others', '--exclude-standard'])
const recent = git(['log', '-12', '--date=format:%Y-%m-%d %H:%M:%S', '--pretty=format:%h  %ad  %s'])

// ── 5. 输出
const L = []
L.push('# Evidence Audit Bundle', '')
L.push(`提取时间（UTC）：${new Date().toISOString()}`)
L.push(`提取脚本：\`scripts/export-audit-bundle.mjs\`（只读，不执行 G5、不跑测试）`, '')

L.push('## 1. 仓库快照', '', '```yaml')
L.push(`commit: ${commit}`, `branch: ${branch}`, `worktree_clean: ${status === ''}`)
L.push('```', '', '### git status（porcelain）', '', '```text', status || '(clean)', '```', '')
L.push('### git diff --stat（tracked）', '', '```text', diffStat || '(no tracked diff)', '```', '')
L.push('### untracked', '', '```text', untracked || '(none)', '```', '')

L.push('## 2. 文件清单与 SHA-256', '', '| 文件 | 字节 | SHA-256 | 提取原因 |', '|---|---|---|---|')
for (const [rel, it] of collected) L.push(`| \`${rel}\` | ${it.size} | \`${it.hash}\` | ${it.why || '-'} |`)
L.push('')

L.push('## 3. 文件原文（原文与摘要分离：每份先给 source 块，再给全文）', '')
for (const [rel, it] of collected) {
  L.push('---', '', `### FILE: ${rel}`, '', '```yaml')
  L.push(`source: { path: ${rel}, sha256: ${it.hash}, size: ${it.size}, extracted: true, content_included: true }`)
  L.push('```', '', '```text', it.content, '```', '')
}

L.push('## 4. 生成器事实源与依赖关系', '')
L.push('| 生成器 | 静态发现的依赖 |', '|---|---|')
const depMap = new Map()
for (const [rel, it] of collected) {
  if (it.why && it.why.startsWith('dependency of ')) {
    const from = it.why.replace('dependency of ', '')
    if (!depMap.has(from)) depMap.set(from, [])
    depMap.get(from).push(rel)
  }
}
for (const f of DEP_FILES) L.push(`| \`${f}\` | ${(depMap.get(f) ?? []).map((x) => '`' + x + '`').join(', ') || '(无静态依赖)'} |`)
L.push('')

L.push('## 5. G5 检查体系', '')
for (const f of ['scripts/draft-selfcheck.mjs', 'scripts/g5-selftest.mjs']) {
  L.push(collected.has(f) ? `- \`${f}\`：**原文已内嵌**（见第 3 节）` : `- \`${f}\`：未提取`)
}
L.push('', '> 本提取脚本**不执行** G5；已记录的历史运行结果见证据包第八节。', '')

L.push('## 6. 独立复审意见', '')
for (const [rel] of collected) if (/H-8-7-v(7|10|11)/.test(rel)) L.push(`- \`${rel}\`（原文见第 3 节）`)
L.push('')

L.push('## 7. 错误履历', '')
L.push(collected.has('docs/错误履历.md') ? '- `docs/错误履历.md`：**原文已内嵌**' : '- `docs/错误履历.md`：未提取')
L.push('')

L.push('## 8. 关键提交记录（最近 12 条）', '', '```text', recent || '(none)', '```', '')

L.push('## 9. 文件 SHA-256 清单（快速核对用）', '', '```text')
for (const [rel, it] of collected) L.push(`${it.hash}  ${rel}`)
L.push('```', '')

L.push('## 10. 未提取项与未解析依赖（不得假装已全部提取）', '', '### 10.1 未提取文件', '')
if (!skipped.length) L.push('(none)')
for (const s of skipped) L.push(`- \`${s.rel}\`：${s.reason}`)
L.push('', '### 10.2 UNRESOLVED_DEPENDENCIES', '')
if (!unresolved.length) L.push('(none)')
for (const u of unresolved) L.push(`- \`${u.from}\` → \`${u.dep}\`：${u.status}`)
L.push('', '### 10.3 提取边界说明', '')
L.push('- 只读：未执行 G5、未跑测试、未改任何项目文件；')
L.push('- 敏感文件（`.env`/密钥/凭据/token）按规则**不提取**；')
L.push('- 动态路径、目录通配、环境变量路径无法静态解析，已列入 10.2；')
L.push(`- 共提取 ${collected.size} 个文件；未提取 ${skipped.length} 项；未解析依赖 ${unresolved.length} 项。`, '')

fs.writeFileSync(OUT, L.join('\n'), 'utf8')
console.log('审计材料已生成：', OUT)
console.log('提取文件数：', collected.size, '｜未提取：', skipped.length, '｜未解析依赖：', unresolved.length)
console.log('commit：', commit, '｜branch：', branch, '｜clean：', status === '')
console.log('bundle sha256 =', sha256(fs.readFileSync(OUT)))
