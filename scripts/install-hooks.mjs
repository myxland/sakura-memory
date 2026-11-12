#!/usr/bin/env node
/**
 * 安装 git hooks（pre-commit → agent-guard）。
 * 用法：node scripts/install-hooks.mjs
 * 说明：.git/hooks 不受版本管理，故用本脚本可重复安装。
 */
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const hooksDir = path.join(root, '.git', 'hooks')
if (!fs.existsSync(hooksDir)) {
  console.error('未找到 .git/hooks，请在仓库根目录运行')
  process.exit(1)
}

const hook = path.join(hooksDir, 'pre-commit')
const body = `#!/bin/sh
# 由 scripts/install-hooks.mjs 生成 —— 强制 AGENTS.md 的 R1–R4
node "$(git rev-parse --show-toplevel)/scripts/agent-guard.mjs"
`
fs.writeFileSync(hook, body, 'utf8')
try { fs.chmodSync(hook, 0o755) } catch { /* Windows 忽略 */ }
console.log(`已安装 pre-commit hook → ${hook}`)
console.log('验证：git commit 时若不通过 agent-guard 将被拒绝（--no-verify 可绕过，但视为违规）')
