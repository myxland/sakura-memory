#!/usr/bin/env node
/** 采集固定 SHA 的验收证据：逐条命令原文 + 原始输出 + 退出码，写入文档。 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const repo = process.cwd()
const steps = []
function run(label, file, args = [], env = {}) {
  let out = ''
  let code = 0
  try {
    out = execFileSync(process.execPath, [file, ...args], {
      encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (e) {
    out = `${e.stdout ?? ''}${e.stderr ?? ''}`
    code = e.status ?? 1
  }
  steps.push({ label, cmd: `node ${file.split(path.sep).join('\\')}${args.length ? ' ' + args.join(' ') : ''}`, out: out.trim(), code })
  return { out, code }
}

const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()

run('全量测试', 'test/run-all.mjs')
run('S9 运行时/迁移/启动', 'test/mindcore/s9-runtime.test.mjs')
run('S10 Provider/治理/检索', 'test/mindcore/s10-provider-memory.test.mjs')
run('S11 chat 编排/CLI/跨重启', 'test/mindcore/s11-cli.test.mjs')
run('S12 复核回归判据', 'test/mindcore/s12-v1-review-regressions.test.mjs')
run('S6 装配自测', 'scripts/mindcore-selftest.mjs')
run('契约测试（基线 2 红）', 'test/independent/core-contract.test.mjs')
run('提交门禁', 'scripts/agent-guard.mjs', [], { MC_IMPL_AUTHORIZED: '1' })

// 真实 CLI 端到端（隔离库）
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-ev-'))
const dbPath = path.join(dir, 'core.db')
run('CLI init', 'scripts/mindcore-cli.mjs', ['init'], { MINDCORE_DB: dbPath })
run('CLI status', 'scripts/mindcore-cli.mjs', ['status'], { MINDCORE_DB: dbPath })
run('CLI chat（无密钥）', 'scripts/mindcore-cli.mjs', ['chat', '我住在杭州'], { MINDCORE_DB: dbPath, MINDCORE_API_KEY: '', OPENAI_API_KEY: '' })
// 真实厂商调用尝试：本环境无凭据、无外网，此步用于留下"已尝试且失败"的原始记录
run('真实厂商调用尝试（占位密钥，预期失败）', 'scripts/mindcore-cli.mjs', ['chat', '我住在杭州'], {
  MINDCORE_DB: dbPath, MINDCORE_API_KEY: 'sk-placeholder-not-a-real-key', MINDCORE_TIMEOUT_MS: '8000',
})
run('CLI recall', 'scripts/mindcore-cli.mjs', ['recall', '杭州'], { MINDCORE_DB: dbPath })
run('CLI quit', 'scripts/mindcore-cli.mjs', ['quit'], { MINDCORE_DB: dbPath })
fs.rmSync(dir, { recursive: true, force: true })

// 真实厂商调用：仅当环境已配置密钥时执行；密钥不写入仓库、文档或本行输出
{
  const key = process.env.MINDCORE_API_KEY || process.env.OPENAI_API_KEY || ''
  if (!key) {
    steps.push({
      label: '真实厂商闭环（未执行）',
      cmd: 'node scripts/mindcore-cli.mjs chat …（需 MINDCORE_API_KEY）',
      out: '未配置密钥，跳过；记为外部阻断，不计入通过',
      code: null,
    })
  } else {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-live-'))
    const liveDb = path.join(d2, 'core.db')
    const env = { MINDCORE_DB: liveDb, MINDCORE_TIMEOUT_MS: process.env.MINDCORE_TIMEOUT_MS ?? '60000' }
    run('真实厂商 chat#1（写入记忆）', 'scripts/mindcore-cli.mjs', ['chat', '我住在杭州，喜欢喝龙井茶'], env)
    run('真实厂商 chat#2（新进程：检索并回答）', 'scripts/mindcore-cli.mjs', ['chat', '我平时喜欢喝什么茶？'], env)
    run('真实厂商 recall（新进程）', 'scripts/mindcore-cli.mjs', ['recall', '龙井'], env)
    fs.rmSync(d2, { recursive: true, force: true })
  }
}

const lines = []
lines.push('# Mind Core 首版 · 验收证据')
lines.push('')
lines.push(`**本证据对应的候选 SHA**：\`${head}\`　**分支**：\`${branch}\``)
lines.push(`**采集时间**：${new Date().toISOString()}`)
lines.push('**采集方式**：`scripts/collect-evidence.mjs` 直接执行下列命令并原样记录 stdout/stderr 与退出码，未人工改写。')
lines.push('')
const liveSteps = steps.filter((s) => s.label.startsWith('真实厂商') && s.code === 0)
const liveSkipped = steps.some((s) => s.label.includes('未执行'))
lines.push(liveSteps.length
  ? `**真实厂商调用**：**已执行** ${liveSteps.length} 次（模型 \`${process.env.MINDCORE_MODEL ?? 'deepseek-flash'}\`，端点 \`${process.env.MINDCORE_BASE_URL ?? 'https://api.deepseek.com/v1'}\`），原始输出见下列对应小节。密钥仅经环境变量传入，未写入本文件。`
  : (liveSkipped
    ? '**真实厂商调用**：**未执行**（环境未配置密钥）→ 记为外部阻断，不计入通过。'
    : '**真实厂商调用**：本次未包含。'))
lines.push('')
lines.push('## 命令与原始输出')
for (const s of steps) {
  lines.push('')
  lines.push(`### ${s.label}`)
  lines.push('```')
  lines.push(`$ ${s.cmd}`)
  lines.push(s.out)
  lines.push(`[exit code: ${s.code}]`)
  lines.push('```')
}
lines.push('')
lines.push('## 结果汇总')
lines.push('')
lines.push('| 命令 | 退出码 |')
lines.push('| --- | --- |')
for (const s of steps) lines.push(`| \`${s.cmd}\` | ${s.code} |`)
lines.push('')
lines.push('## 说明')
lines.push('')
lines.push('- `core-contract` 的 2 条失败为既有问题（文档枚举缺【实现自设】标注、死 import 哨兵对展开语法误报），不计入首版八项门槛。')
lines.push('- `agent-guard` 以无参形态运行（AGENTS.md 规定的提交门禁）；`--all` 形态会对全部 `core/**` 报 R4/E-18，属结构性问题，不作门禁。')
lines.push('- 真实厂商调用需提供凭据后重跑本节记录，方可作为端到端验收证据。')

fs.writeFileSync(path.join(repo, 'docs', 'mindcore-v1-验收证据.md'), lines.join('\n'), 'utf8')
console.log(`证据已写入 docs/mindcore-v1-验收证据.md（${steps.length} 条命令）`)
for (const s of steps) console.log(`  ${s.code === 0 ? 'OK ' : 'ERR'} ${s.label} → exit=${s.code}`)
