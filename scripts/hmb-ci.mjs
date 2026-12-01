#!/usr/bin/env node
/** v49 HMB runner CI 门禁：不依赖外部模型，只验证配置/套件/基础库。 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const hmb = process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench'
let failed = 0
const run = (args, label) => {
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 120000 })
  const ok = r.status === 0
  console.log(`${ok ? '✅' : '❌'} ${label}`)
  if (!ok) { failed += 1; console.log((r.stdout || '') + (r.stderr || '')) }
}
run(['scripts/hmb-run.mjs', '--list'], 'runner 套件清单')
run(['test/accept/hmb-runner.mjs'], 'runner 库测试')
const required = ['mcq/e2e-simple/题目_选择题_150.json', 'mcq/reasoning/题目_六元素判断题_476.json', 'mcq/persona/K_persona_consistency_v2.json']
if (fs.existsSync(hmb)) {
  const missing = required.filter((x) => !fs.existsSync(path.join(hmb, x)))
  if (missing.length) { failed += 1; console.log(`❌ HMB 题库缺失：${missing.join(', ')}`) }
  else console.log('✅ HMB 题库存在')
} else {
  console.log(`⏭️ HMB_DIR 不存在（${hmb}），跳过题库检查；不伪造 pass`)
}
if (failed) process.exit(1)
