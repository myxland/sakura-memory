#!/usr/bin/env node
/**
 * 验收运行器：按 §16.5 的 25 项逐条执行，输出可直接粘进报告的表格。
 *
 * 用法：
 *   node test/accept/run.mjs                 # 全部（按当前档位判适用性）
 *   node test/accept/run.mjs --tier L0       # 指定档位
 *   node test/accept/run.mjs --only 1a,2,15  # 只跑指定项
 *   node test/accept/run.mjs --json          # 机器可读
 *
 * 状态语义（不得混用）：
 *   pass          实际执行并全部断言通过
 *   fail          执行了但断言失败（附原因）
 *   not_applicable 当前档位不适用（附档位证据）
 *   pending_impl  尚未实现该用例（**不得**计为通过）
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CASES } from './harness.js'

const here = path.dirname(fileURLToPath(import.meta.url))

function parse(argv) {
  const out = { tier: 'L1', only: null, json: false }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tier') out.tier = argv[++i]
    else if (argv[i] === '--only') out.only = argv[++i].split(',').map((s) => s.trim())
    else if (argv[i] === '--json') out.json = true
  }
  return out
}

/** 已实现的用例模块（新增实现时在此登记） */
const MODULES = ['cases/deletion.mjs', 'cases/ledger.mjs', 'cases/consistency.mjs', 'cases/recovery.mjs', 'cases/interruption.mjs', 'cases/l2.mjs']

async function loadCases() {
  const registry = {}
  for (const rel of MODULES) {
    const mod = await import(new URL(rel, import.meta.url))
    Object.assign(registry, mod.cases ?? {})
  }
  return registry
}

function applicable(caseDef, tier) {
  return caseDef.tier.includes(tier)
}

async function main() {
  const opts = parse(process.argv.slice(2))
  const registry = await loadCases()
  const rows = []
  const startedAt = new Date()

  for (const def of CASES) {
    if (opts.only && !opts.only.includes(def.id)) continue
    const app = applicable(def, opts.tier)
    if (app === 'l2_unsupported') {
      rows.push({
        id: def.id,
        status: 'not_applicable',
        detail: '本实现无 L2 部署档（协调服务仅故障桩，见 DEVIATIONS D-003）',
        title: def.title,
        ms: 0,
      })
      continue
    }
    if (app === false) {
      rows.push({
        id: def.id,
        status: 'not_applicable',
        detail: `当前档位 ${opts.tier} 不适用（适用档位：${def.tier.join('/')}）`,
        title: def.title,
        ms: 0,
      })
      continue
    }
    const fn = registry[def.id]
    if (!fn) {
      rows.push({ id: def.id, status: 'pending_impl', detail: '该用例尚未实现（不得计为通过）', title: def.title, ms: 0 })
      continue
    }
    const t0 = Date.now()
    try {
      const detail = await fn()
      rows.push({ id: def.id, status: 'pass', detail: String(detail ?? 'ok'), title: def.title, ms: Date.now() - t0 })
    } catch (error) {
      rows.push({ id: def.id, status: 'fail', detail: error.message, title: def.title, ms: Date.now() - t0 })
    }
  }

  const summary = {
    legal: rows.length,
    pass: rows.filter((r) => r.status === 'pass').length,
    fail: rows.filter((r) => r.status === 'fail').length,
    not_applicable: rows.filter((r) => r.status === 'not_applicable').length,
    pending_impl: rows.filter((r) => r.status === 'pending_impl').length,
  }

  if (opts.json) {
    console.log(JSON.stringify({ tier: opts.tier, startedAt: startedAt.toISOString(), summary, rows }, null, 2))
  } else {
    console.log(`# §16.5 验收（档位 ${opts.tier}）  ${startedAt.toISOString()}`)
    console.log('')
    console.log('| 用例 | 结果 | 说明 | 耗时 |')
    console.log('|---|---|---|---|')
    for (const r of rows) {
      const icon = r.status === 'pass' ? '✅ pass' : r.status === 'fail' ? '❌ fail' : r.status === 'not_applicable' ? '— n/a' : '… pending'
      const detail = String(r.detail).replace(/\|/g, '\\|').slice(0, 160)
      console.log(`| ${r.id} | ${icon} | ${detail} | ${r.ms}ms |`)
    }
    console.log('')
    console.log(`合计 ${summary.legal} 项：pass ${summary.pass} / fail ${summary.fail} / not_applicable ${summary.not_applicable} / pending_impl ${summary.pending_impl}`)
  }

  const outFile = path.join(here, 'last-run.json')
  fs.writeFileSync(outFile, JSON.stringify({ tier: opts.tier, startedAt: startedAt.toISOString(), summary, rows }, null, 2))
  console.error(`\n[run] 结果已写入 ${path.relative(process.cwd(), outFile)}`)

  return summary.fail > 0 ? 1 : 0
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(`运行器错误：${error.message}`)
    console.error(error.stack)
    process.exit(2)
  })
