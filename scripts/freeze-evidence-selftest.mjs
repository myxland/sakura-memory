#!/usr/bin/env node
/**
 * A-5 反例测试（`scripts/freeze-evidence-selftest.mjs`）
 * 验收：命令三态（成功有输出 / 成功无输出 / 失败）不得被折叠。
 *   1) 有效 Git 仓库 + 干净工作区 → git_status=clean、worktree_clean=true
 *   2) 有效 Git 仓库 + 修改文件     → git_status=dirty、worktree_clean=false
 *   3) 非 Git 目录                  → git_status=unknown、worktree_clean=null
 *   4) Git 可执行文件不存在          → git_status=unknown（错误被保留）
 *   5) core_diff 三态：empty / non_empty / unknown
 * 只读项目；所有临时仓库建在系统临时目录，退出时删除。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { probeGit, probeCoreDiff } from './freeze-evidence.mjs'

const ROOT = process.cwd()
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'a5-selftest-'))
const results = []
const rec = (name, ok, detail) => results.push({ name, ok, detail })

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

// 1) 干净仓库
const repo = path.join(tmp, 'repo')
fs.mkdirSync(repo)
git(['init', '-q'], repo)
git(['config', 'user.email', 'selftest@example.com'], repo)
git(['config', 'user.name', 'selftest'], repo)
fs.writeFileSync(path.join(repo, 'a.txt'), 'x')
git(['add', '.'], repo)
git(['commit', '-qm', 'init'], repo)
{
  const r = probeGit(repo)
  rec('1 干净仓库 → clean/true', r.git_status === 'clean' && r.worktree_clean === true, JSON.stringify(r))
}

// 2) 脏仓库
fs.writeFileSync(path.join(repo, 'a.txt'), 'changed')
{
  const r = probeGit(repo)
  rec('2 修改后 → dirty/false', r.git_status === 'dirty' && r.worktree_clean === false, JSON.stringify(r))
}

// 3) 非 Git 目录
const plain = path.join(tmp, 'plain')
fs.mkdirSync(plain)
{
  const r = probeGit(plain)
  rec('3 非 Git 目录 → unknown/null', r.git_status === 'unknown' && r.worktree_clean === null && r.exit_code !== 0, JSON.stringify(r))
}

// 4) Git 可执行不存在（命令失败不得被吞）
{
  const r = probeGit(repo, 'definitely-not-a-git-binary')
  rec('4 Git 不存在 → unknown 且保留错误', r.git_status === 'unknown' && r.error.length > 0 && r.exit_code !== 0, JSON.stringify(r).slice(0, 200))
}

// 5) core_diff 三态
{
  git(['config', 'user.email', 'selftest@example.com'], repo)
  fs.mkdirSync(path.join(repo, 'core'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'core', 'x.js'), '1')
  git(['add', '.'], repo)
  git(['commit', '-qm', 'core'], repo)
  const base = git(['rev-parse', 'HEAD'], repo).trim()
  const empty = probeCoreDiff(repo, base)
  rec('5a core 无差异 → empty', empty.state === 'empty', JSON.stringify(empty))

  fs.writeFileSync(path.join(repo, 'core', 'x.js'), '2')
  git(['add', '.'], repo)
  git(['commit', '-qm', 'core change'], repo)
  const nonEmpty = probeCoreDiff(repo, base)
  rec('5b core 有差异 → non_empty', nonEmpty.state === 'non_empty', JSON.stringify(nonEmpty))

  const unknown = probeCoreDiff(repo, base, 'definitely-not-a-git-binary')
  rec('5c 命令失败 → unknown', unknown.state === 'unknown' && unknown.exit_code !== 0, JSON.stringify(unknown).slice(0, 200))
}

let failed = 0
console.log('\nA-5 反例测试（命令三态不得折叠）\n')
for (const r of results) {
  if (!r.ok) failed += 1
  console.log(`${r.ok ? '✅' : '❌'} ${r.name}\n     ${r.detail}`)
}
console.log(`\n合计 ${results.length}：PASS ${results.length - failed} / FAIL ${failed}`)
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`临时仓库已清理（${path.basename(path.dirname(tmp))}）；结果：${failed ? 'FAIL' : 'PASS'}\n`)
process.exit(failed ? 1 : 0)
