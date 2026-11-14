#!/usr/bin/env node
/** 第 1 批的测试入口：node next/test/run-all.mjs（等价于逐文件跑） */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NODE = process.execPath
const FILES = ['constants', 'errors', 'params', 'schema', 'structure', 'behaviour', 'guards']

let totalPass = 0, totalFail = 0, crashed = []
for (const f of FILES) {
  const p = spawnSync(NODE, [path.join(HERE, `${f}.test.mjs`)], { encoding: 'utf8' })
  const out = p.stdout || ''
  const m = /结果：(\d+) 通过 \/ (\d+) 失败/.exec(out)
  if (m) { totalPass += Number(m[1]); totalFail += Number(m[2]) }
  else crashed.push(f)
  const line = out.split('\n').filter((l) => l.startsWith('结果'))[0] || '(无结果行)'
  console.log(`${f.padEnd(10)} ${line}`)
  for (const l of out.split('\n').filter((x) => x.trim().startsWith('✗'))) console.log('   ', l.trim())
  if (p.status !== 0 && totalFail === 0) console.log('   (exit', p.status, ')')
}

// C-6: register every test/mindcore/*.test.mjs so this entry has real coverage of the 1A slices
const MC_DIR = path.join(HERE, "mindcore")
const mcFiles = fs.existsSync(MC_DIR) ? fs.readdirSync(MC_DIR).filter((f) => f.endsWith(".test.mjs")).sort() : []
for (const f of mcFiles) {
  const r = spawnSync(NODE, [path.join(MC_DIR, f)], { encoding: "utf8" })
  const out = (r.stdout || "") + (r.stderr || "")
  const m = /合计\s*(\d+)\s*：PASS (\d+) \/ FAIL (\d+)/.exec(out)
  if (m) { totalPass += Number(m[2]); totalFail += Number(m[3]) }
  else crashed.push(f)
  const line = (out.split("\n").find((l) => l.includes("合计")) || "(no total)").trim()
  console.log(`mindcore/${f.replace(".test.mjs", "").padEnd(18)} ${line}`)
}

// A 级验收套件：test/independent/**（裁决授权纳入统一入口；不改动任何既有断言）
const IND_DIR = path.join(HERE, "independent")
const indFiles = fs.existsSync(IND_DIR) ? fs.readdirSync(IND_DIR).filter((f) => f.endsWith(".test.mjs")).sort() : []
const IND_TIMEOUT = Number(process.env.MC_IND_TIMEOUT_MS ?? 180000)
let indPass = 0, indFail = 0
const indUnparsed = []
for (const f of indFiles) {
  const r = spawnSync(NODE, [path.join(IND_DIR, f)], { encoding: "utf8", timeout: IND_TIMEOUT, maxBuffer: 64 * 1024 * 1024 })
  const out = (r.stdout || "") + (r.stderr || "")
  const m = /结果：(\d+) 通过 \/ (\d+) 失败/.exec(out)
  if (m) {
    indPass += Number(m[1]); indFail += Number(m[2])
    totalPass += Number(m[1]); totalFail += Number(m[2])
  } else {
    // 无标准结果行：如实记为"未统计"，不计入通过
    indUnparsed.push(`${f}(exit=${r.error?.code === 'ETIMEDOUT' ? `超时>${IND_TIMEOUT}ms` : r.status})`)
  }
  const line = (out.split("\n").find((l) => l.startsWith("结果")) || "(无标准结果行)").trim()
  console.log(`independent/${f.replace(".test.mjs", "").padEnd(22)} ${line}`)
  for (const l of out.split('\n').filter((x) => x.trim().startsWith('✗'))) console.log('   ', l.trim())
}
if (indUnparsed.length) crashed.push(...indUnparsed)

console.log(`\n各套件：根 ${FILES.length} / mindcore ${mcFiles.length} / independent(A 级) ${indFiles.length}`)
console.log(`A 级小计：${indPass} 通过 / ${indFail} 失败 ｜ 未统计 ${indUnparsed.length}`)
console.log(`\n合计（全部已执行套件）：${totalPass} 通过 / ${totalFail} 失败`
  + (indUnparsed.length ? ` ｜ 未统计：${indUnparsed.join(',')}` : '')
  + (crashed.length ? ` ｜ 崩溃：${crashed.filter((c) => !indUnparsed.includes(c)).join(',') || '无'}` : ''))
process.exit(totalFail || crashed.length ? 1 : 0)
