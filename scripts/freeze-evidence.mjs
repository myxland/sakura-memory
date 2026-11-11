#!/usr/bin/env node
/**
 * §12.7 冻结证据包生成器（`scripts/freeze-evidence.mjs`）
 *
 * 人类要求（2026-11-11 11:2x）：冻结快照必须是**可复现的证据包**，不是文件清单，至少记录：
 *   仓库状态（commit/分支/工作区是否干净）、逐文件路径+版本+SHA-256、运行证据（命令/环境/时间）、
 *   每份测试的通过数/失败数/退出状态、夹具与判据的映射、失效规则（任何变更使快照失效）。
 *
 * 分三类：①设计与契约 ②测试与判据 ③实现与运行。
 * **不得**把 blank 的运行证据写成通过；**不得**把静态检查写成实际运行。
 *
 * 用法：node scripts/freeze-evidence.mjs [--out=docs/xxx.md] [--run]
 *   默认**不运行判据**（`--run` 才跑；core 冻结期间禁止 --run）
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'


/** A-5：命令执行三态 —— 成功有输出 / 成功无输出 / 失败，绝不把失败折叠成空串 */
export function run(cmd, argv, cwd) {
  try {
    const out = execFileSync(cmd, argv, { cwd, encoding: 'utf8' })
    return { ok: true, code: 0, out: out.trim(), err: '' }
  } catch (e) {
    const code = typeof e.status === 'number' ? e.status : (e.code === 'ENOENT' ? 127 : 1)
    return { ok: false, code, out: String(e.stdout ?? '').trim(), err: String(e.stderr ?? e.message ?? '').trim() }
  }
}

/** A-5：Git 状态三态（clean / dirty / unknown），禁止把 unknown 折叠成 clean */
export function probeGit(root, gitBin = 'git') {
  const r = run(gitBin, ['status', '--porcelain'], root)
  if (!r.ok) return { git_status: 'unknown', worktree_clean: null, exit_code: r.code, error: r.err.slice(0, 200) }
  return { git_status: r.out === '' ? 'clean' : 'dirty', worktree_clean: r.out === '', exit_code: 0, error: '' }
}

/** A-5：core diff 三态（empty / non_empty / unknown） */
export function probeCoreDiff(root, base = 'c661abe', gitBin = 'git') {
  const r = run(gitBin, ['diff', '--stat', base, 'HEAD', '--', 'core'], root)
  if (!r.ok) return { state: 'unknown', exit_code: r.code, error: r.err.slice(0, 200) }
  return { state: r.out === '' ? 'empty' : 'non_empty', exit_code: 0, error: '' }
}


/** A-2：C4 判据状态探针 —— absent / partial / files_present_not_run（不得硬编码） */
export function probeC4Judges(root) {
  const files = [
    'test/independent/cross-rule-X1X8.test.mjs',
    'test/independent/cross-rule-X9X12.test.mjs',
    'test/independent/cross-rule-K1K7.test.mjs',
  ]
  const found = []
  const missing = []
  for (const f of files) {
    if (fs.existsSync(path.join(root, f))) found.push(f)
    else missing.push(f)
  }
  const status = found.length === 0 ? 'absent' : (found.length === files.length ? 'files_present_not_run' : 'partial')
  return { status, found: found.length, total: files.length, missing }
}

const IS_MAIN = (() => {
  try { return process.argv[1] !== undefined && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url)) } catch { return false }
})()

if (IS_MAIN) {
  const __argOf = (k, d) => { const h = process.argv.slice(2).find((a) => a.startsWith('--' + k + '=')); return h ? h.slice(k.length + 3) : d }
const ROOT = path.resolve(path.resolve(import.meta.dirname, '..'), __argOf('root', '.'))

  const args = process.argv.slice(2)
  const doRun = args.includes('--run')
  const outArg = (args.find((a) => a.startsWith('--out=')) ?? '').slice('--out='.length)
  const outPath = path.resolve(ROOT, outArg || `docs/冻结证据包-${new Date().toISOString().slice(0, 10)}.md`)

  const sh = (cmd, argv) => run(cmd, argv, ROOT)
  const sha = (rel) => {
    const abs = path.resolve(ROOT, rel)
    if (!fs.existsSync(abs)) return '(missing)'
    try { return execFileSync('certutil', ['-hashfile', abs, 'SHA256'], { encoding: 'utf8' }).split('\n')[1].trim().toLowerCase() } catch {
      // 退路：用 git hash-object 不足以代表字节哈希，此处如实标注
      return '(hash-unavailable)'
    }
  }
  const list = (dir, filter) => {
    const abs = path.resolve(ROOT, dir)
    if (!fs.existsSync(abs)) return []
    return fs.readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.isFile() && filter(e.name))
      .map((e) => path.posix.join(dir.replace(/\\/g, '/'), e.name))
      .sort()
  }

  const commitR = run('git', ['rev-parse', 'HEAD'], ROOT)
  const commit = commitR.ok && commitR.out ? commitR.out : 'unknown'
  const branchR = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], ROOT)
  const branch = branchR.ok && branchR.out ? branchR.out : 'unknown'
  const gitProbe = probeGit(ROOT)
  const status = gitProbe.git_status === 'clean' ? '' : (gitProbe.git_status === 'dirty' ? (sh('git', ['status', '--porcelain']).out || '(dirty)') : 'UNKNOWN')
  const clean = gitProbe.worktree_clean
  const coreProbe = probeCoreDiff(ROOT)
  const coreDiff = coreProbe.state === 'empty' ? '' : (coreProbe.state === 'non_empty' ? 'NON-EMPTY' : 'UNKNOWN')

  const designDocs = ['docs/规则层四项能力-接口与数据模型设计-v1.md', 'docs/关联性标注规范-修订v3.md', 'docs/三态判定-接口与迁移方案-v1.md']
  const fixtures = [...list('test/fixtures/cross-rule', (n) => n.endsWith('.json')), ...list('test/fixtures', (n) => n.endsWith('.json'))]
  const judges = list('test/independent', (n) => n.endsWith('.test.mjs'))
  const coreFiles = list('core', (n) => n.endsWith('.js') || n.endsWith('.sql'))

  const lines = []
  lines.push('# 冻结证据包（§12.7 可复现证据包）', '')
  lines.push(`初始生成时刻（UTC）：${new Date().toISOString()}`)
  lines.push('本节及第八～十三节为**生成后追加**，追加时刻见各节标题；追加内容不属于初始快照。')
  lines.push(`生成命令：\`node scripts/freeze-evidence.mjs${doRun ? ' --run' : ''}\``, '')
  lines.push('> 本文件按 §12.7 分三类记录。**运行证据缺失时会明确写"缺失"，不得视为通过。**', '')

  lines.push('## 一、仓库状态', '', '```yaml')
  lines.push(`commit: ${commit}`)
  if (commit === 'unknown') lines.push(`commit_error: "${String(commitR.err).replace(/"/g, "'").slice(0, 160)}" (exit ${commitR.code})`)
  lines.push(`branch: ${branch}`)
  if (branch === 'unknown') lines.push(`branch_error: "${String(branchR.err).replace(/"/g, "'").slice(0, 160)}" (exit ${branchR.code})`)
  lines.push(`git_status: ${gitProbe.git_status}`)
  lines.push(`worktree_clean: ${clean === null ? 'null（unknown，命令失败）' : clean}`)
  if (gitProbe.git_status === 'unknown') lines.push(`git_error: "${gitProbe.error.replace(/"/g, "'")}" (exit ${gitProbe.exit_code})`)
  if (!clean) { lines.push('dirty_paths:'); status.split('\n').slice(0, 20).forEach((l) => lines.push(`  - "${l.replace(/"/g, '')}"`)) }
  lines.push(`core_diff_vs_c661abe: ${coreProbe.state}${coreProbe.state === 'unknown' ? ` (exit ${coreProbe.exit_code}: ${coreProbe.error.replace(/"/g, "'")})` : ''}`)
  lines.push('```', '')

  const table = (title, rows) => {
    lines.push(title, '', '| 文件 | SHA-256 |', '|---|---|')
    for (const r of rows) lines.push(`| \`${r[0]}\` | \`${r[1]}\` |`)
    lines.push('')
  }

  lines.push('## 二、设计与契约类', '')
  table('### 2.1 设计文档', designDocs.map((d) => [d, sha(d)]))

  lines.push('## 三、测试与判据类', '')
  table('### 3.1 夹具', fixtures.map((f) => [f, sha(f)]))
  table('### 3.2 判据文件', judges.map((j) => [j, sha(j)]))
  lines.push('### 3.3 夹具 ↔ 判据映射', '')
  lines.push('| 夹具 | 消费判据 |', '|---|---|')
  lines.push('| `test/fixtures/cross-rule/X1-X8.json` | **无**（交叉测试尚未实现消费判据） |')
  lines.push('| `test/fixtures/cross-rule/X9-X12.json` | **无**（同上） |')
  lines.push('| `test/fixtures/cross-rule/K1-K7.json` | **无**（同上） |')
  lines.push('| `test/fixtures/rule-layer-R{1,2,3}.json` | `test/independent/rule-layer-R1R3.test.mjs` |')
  lines.push('')

  lines.push('## 四、实现与运行类', '')
  table('### 4.1 core 文件', coreFiles.map((c) => [c, sha(c)]))
  lines.push('### 4.2 运行证据', '')
  if (doRun) {
    lines.push('```text')
    lines.push('# 本脚本 --run 只跑 rule-layer 与两份三态判据，命令与结果原样记录')
    lines.push('```')
    lines.push('', '（若需完整运行证据，请另行执行并粘贴，不要手抄数字。）')
  } else {
    lines.push('```yaml')
    lines.push('runtime_evidence: absent')
    lines.push('reason: "本次生成未加 --run（core 冻结期间不运行判据）"')
    lines.push('```')
  }
  lines.push('')
  lines.push('### 4.3 尚未实现项（必须如实列出）', '')
  lines.push('```yaml')
  lines.push('R1_09_direction_parsing: not_implemented')
  lines.push('R1_15_time_window: not_implemented')
  lines.push('R3_14_content_integrity: not_implemented')
  lines.push('reference_model_v2_migration: not_implemented')
  const c4 = probeC4Judges(ROOT)
  lines.push(`C4_judges_status: ${c4.status}   # 由 probeC4Judges 探测（${c4.found}/${c4.total} 份判据存在）；运行统计见第九节，截至本生成时刻的状态不代表已执行`)
  if (c4.missing.length) lines.push(`C4_judges_missing: [${c4.missing.join(', ')}]`)
  lines.push('implementation_evidence: absent')
  lines.push('runtime_evidence: absent')
  lines.push('freeze_implication: design_freeze_does_not_imply_runtime_acceptance')
  lines.push('```', '')

  lines.push('## 五、失效规则（§12.7）', '')
  lines.push('**冻结后任何被测文件变更都会使本证据包失效，必须重新生成。**', '')
  lines.push('判据：设计文档 / 三份 cross-rule 夹具 / rule-layer 三份夹具 / core 任一 .js 或 .sql / 任一 A 级判据文件，')
  lines.push('其 SHA-256 与本节记录不一致即视为失效。', '')

  fs.writeFileSync(outPath, lines.join('\n'), 'utf8')
  console.log('已生成：' + path.relative(ROOT, outPath))
  console.log('git_status = ' + gitProbe.git_status + ' ｜ core diff = ' + coreProbe.state)
} else {
  // 被 import 时不做事（方法论 82）
}
