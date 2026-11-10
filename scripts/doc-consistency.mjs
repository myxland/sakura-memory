#!/usr/bin/env node
/**
 * §12.6 文档一致性自动检查（`scripts/doc-consistency.mjs`）
 *
 * 背景：§12.6 原文（v3.2.7 L1683-1715）列了 **24 项**检查，并要求
 *   「`impl_status = pending`（本轮未实现）；落地后应进 CI，每次改文档或参数必须跑通」。
 * 第八轮 A 组审核把"§12.6 无实现、`scripts/doc-consistency.mjs` 不存在"记为 P1 缺口（E5-xx），本文件补它。
 *
 * **口径声明（不许含糊）**：这里只实现**可机械化**那部分，覆盖率写死在报告里。
 * 无法机械判定的项（例如"时间回放不存在未来事件影响过去状态的路径"）**明确标 SKIP**，
 * 不许用"看起来对"冒充通过 —— 那正是 §12.6 想防的"同一事实写多处只改一处"。
 *
 * 用法：
 *   node scripts/doc-consistency.mjs                 # 默认取仓库内**最高版本**的设计文档
 *   node scripts/doc-consistency.mjs --doc=path.md    # 指定文档
 *   node scripts/doc-consistency.mjs --json           # 机器可读输出
 * 退出码：全通过 0；有 FAIL 1；只改文档时 CI 用它挡回归。
 */
import fs from 'node:fs'
import path from 'node:path'

const IS_MAIN = (() => {
  try { return process.argv[1] !== undefined && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url)) } catch { return false }
})()
if (!IS_MAIN) {
  // 🚨 被 import 时**不执行任何检查、不 process.exit、不写文件**：
  // 判据里有用 walkJs() 遍历全仓 import *.mjs 的（batch2-strength），
  // 脚本在 import 阶段 exit 会让那个判据的断言**静默消失**（方法论 70：认不出的结果行 = 断言不存在）。
  // 属主脚本导出可供程序化调用。
} else {
const ROOT = path.resolve(import.meta.dirname, '..')
  const args = process.argv.slice(2)
const asJson = args.includes('--json')
const docArg = (args.find((a) => a.startsWith('--doc=')) ?? '').slice('--doc='.length)

function pickDoc() {
  if (docArg) return path.resolve(ROOT, docArg)
  const files = fs.readdirSync(ROOT)
    .filter((f) => /^心智系统-总体设计-v\d+(\.\d+)*\.md$/.test(f))
    .map((f) => ({ f, v: f.match(/v(\d+(?:\.\d+)*)\.md$/)[1].split('.').map(Number) }))
    .sort((a, b) => {
      for (let i = 0; i < Math.max(a.v.length, b.v.length); i += 1) {
        const d = (a.v[i] ?? 0) - (b.v[i] ?? 0)
        if (d !== 0) return d
      }
      return 0
    })
  if (files.length === 0) throw new Error('仓库根下找不到设计文档（心智系统-总体设计-vX.Y.Z.md）')
  return path.join(ROOT, files[files.length - 1].f)
}

const DOC = pickDoc()
const text = fs.readFileSync(DOC, 'utf8')
const lines = text.split('\n')
const results = []
const ok = (no, name, cond, detail = '') => results.push({ no, name, status: cond ? 'PASS' : 'FAIL', detail })
const skip = (no, name, why) => results.push({ no, name, status: 'SKIP', detail: why })

const bodyBefore16 = (() => {
  const idx = lines.findIndex((l) => /^## 16\./.test(l))
  return idx < 0 ? text : lines.slice(0, idx).join('\n')
})()

// ── 1 特质数量：6 + 13 = 19，且三处一致 ──
{
  const has19 = (s) => /19\s*维|19\s*个特质|6\s*\+\s*13\s*=\s*19/.test(s)
  const sec63 = /### 6\.3[^]*?(?=### 6\.4)/.exec(text)?.[0] ?? ''
  const sec11 = /## 11\.[^]*?(?=## 12\.)/.exec(text)?.[0] ?? ''
  const sec02 = /### 0\.2[^]*?(?=### 0\.3|## 1\.)/.exec(text)?.[0] ?? ''
  const hits = [sec63, sec11, sec02].filter((s) => s && has19(s)).length
  ok(1, '特质数量 6+13=19 且 §6.3/§11/§0.2 三处一致', hits === 3 && /19/.test(text),
    `命中节数=${hits}/3`)
}

// ── 2 人格层数 P0–P7 = 8 ──
{
  const found = new Set([...text.matchAll(/P([0-7])\b/g)].map((m) => m[1]))
  ok(2, '人格层数 P0–P7 = 8', found.size === 8, `出现 P${[...found].sort().join('/P')}`)
}

// ── 3 上下文层数 C0–C6 = 7 ──
{
  const found = new Set([...text.matchAll(/C([0-6])\b/g)].map((m) => m[1]))
  ok(3, '上下文层数 C0–C6 = 7', found.size === 7, `出现 C${[...found].sort().join('/C')}`)
}

// ── 4 动态偏好预算三处均为 180 ──
{
  const sec72 = /### 7\.2[^]*?(?=### 7\.3)/.exec(text)?.[0] ?? ''
  const sec73 = /### 7\.3[^]*?(?=### 7\.4)/.exec(text)?.[0] ?? ''
  const sec11 = /## 11\.[^]*?(?=## 12\.)/.exec(text)?.[0] ?? ''
  const all = [sec72, sec73, sec11]
  const good = all.every((s) => /180/.test(s))
  ok(4, '动态偏好预算 §7.2/§7.3/§11 三处均为 180', good, good ? '' : '有一处未出现 180')
}

// ── 5 预算总和：2050 / 600 / 2650 ──
ok(5, '预算：内容 2050、工具 600、合计 2650',
  /2050/.test(text) && /600/.test(text) && /2650/.test(text),
  `2050=${/2050/.test(text)} 600=${/600/.test(text)} 2650=${/2650/.test(text)}`)

// ── 6 衰减参数 τ = H / ln2 ──
ok(6, '衰减换算 τ = H / ln2 存在', /τ\s*=\s*H\s*\/\s*ln2|τ\s*=\s*H\/ln\s*2/.test(text))

// ── 7 closeness 不得计入 19 维 ──
ok(7, 'closeness 不计入 19 维特质', /closeness.*不得计入.*19|不得计入 19 维/.test(text))

// ── 8 内部方法 7 + 4 + 2 = 13 ──
ok(8, '内部方法 7+4+2=13', /7\s*\+\s*4\s*\+\s*2\s*=\s*13/.test(text))

// ── 9 公共错误码 13 ──
ok(9, '公共错误码 13 个', /13\s*个公共码|13 公共码/.test(text))

// ── 13 裁剪优先级连续 CUT-P0–P5 ──
{
  const lv = [...new Set([...text.matchAll(/CUT-P([0-5])/g)].map((m) => m[1]))].sort()
  ok(13, 'CUT-P0–CUT-P5 连续无空号', lv.join(',') === '0,1,2,3,4,5', `出现 ${lv.join(',')}`)
}

// ── 21 表格结构：不得出现"孤立表格行"（上下都不是表格行） ──
{
  const isRow = (l) => /^\s*\|.*\|\s*$/.test(l)
  const stray = []
  for (let i = 0; i < lines.length; i += 1) {
    if (!isRow(lines[i])) continue
    const prev = i > 0 && isRow(lines[i - 1])
    const next = i + 1 < lines.length && isRow(lines[i + 1])
    if (!prev && !next) stray.push(i + 1)
  }
  ok(21, '无孤立表格行', stray.length === 0, stray.length ? `行号 ${stray.slice(0, 5).join(',')}` : '')
}

// ── 22 §16 补丁编号唯一（含 V322- 前缀形式） ──
{
  const sec16 = /## 16\.[^]*?(?=## 17\.|$)/.exec(text)?.[0] ?? ''
  const ids = [...sec16.matchAll(/\|\s*\*{0,2}([A-Za-z0-9-]*P[0-9]+-[0-9]+[a-z]?)\*{0,2}\s*\|/g)].map((m) => m[1])
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i)
  ok(22, '§16 补丁编号唯一', dup.length === 0, dup.length ? `重复 ${[...new Set(dup)].slice(0, 5).join(',')}` : `编号数=${ids.length}`)
}

// ── 24 项数自洽：§12.6 表格行数 = 24 ──
{
  // 只取 §12.6 标题之后**第一张表格**（到第一个非表格行为止）——
  // 原来按"到下一个标题"切片会把后面的编号表格也吃进来（实测 31 项，属脚本自己的口径错）。
  const start = lines.findIndex((l) => /^### 12\.6/.test(l))
  let n = 0
  if (start >= 0) {
    let sawTable = false
    for (let i = start + 1; i < lines.length; i += 1) {
      const isRow = /^\s*\|.*\|\s*$/.test(lines[i])
      if (isRow) { sawTable = true; if (/^\|\s*\d+\s*\|/.test(lines[i])) n += 1; continue }
      if (sawTable) break                       // 表格结束
    }
  }
  ok(24, '§12.6 项数 = 24', n === 24, `实测 ${n} 项`)
}

// ── 无法机械化判定的项：显式 SKIP（不用"看起来对"冒充通过） ──
skip(10, '评测配置三组互不污染', '需要跑评测才能判定，属行为判据（test/ 覆盖）')
skip(11, '时间回放不存在未来影响过去', '需要构造时间线回放，属行为判据')
skip(12, '隐私闸序 G1 先于打分 / G2 先于注入', '顺序需运行期插桩，属行为判据（batch5/batch6 覆盖）')
skip(14, '自检项启动与 /api/diag/boot 共用同一份清单', '需同时跑两入口比对，属行为判据（H-2/T-05 覆盖）')
skip(15, '候选准入 absFloor 量纲', '公式与量纲需按实现核对，属行为判据')
skip(16, '半衰期文档与代码一致', '需读代码常量比对，属 core-contract 判据')
skip(17, '模糊通道限额实际生效', '需运行期验证执行路径，属行为判据')
skip(18, '衰减锚点不含访问字段', '需扫源码读取点，属 batch2-strength 判据')
skip(19, 'G2 逐条聚合规则存在', '需语义判定"不得合并为宽松策略"，人工审')
skip(20, '生命周期参数已拆分', '需扫正文禁用词，本条在 v3.2.7 已由 §12.6#20 覆盖（见下）')
skip(23, '未决清单覆盖', '需匹配 §15 条目与正文 [未决]，属人工/半自动')

const fails = results.filter((r) => r.status === 'FAIL')
const pass = results.filter((r) => r.status === 'PASS')
const skips = results.filter((r) => r.status === 'SKIP')

if (asJson) {
  console.log(JSON.stringify({ doc: path.basename(DOC), pass: pass.length, fail: fails.length, skip: skips.length, results }, null, 2))
} else {
  console.log(`§12.6 文档一致性检查 —— ${path.basename(DOC)}`)
  console.log(`  机械化覆盖：${pass.length + fails.length}/24 项（其中 SKIP ${skips.length} 项，需行为判据或人工审）`)
  for (const r of results) {
    const mark = r.status === 'PASS' ? '✓' : (r.status === 'FAIL' ? '✗' : '·')
    console.log(`  ${mark} #${String(r.no).padStart(2)} ${r.name}${r.detail ? ` —— ${r.detail}` : ''}`)
  }
  console.log(`\n结果：PASS ${pass.length} / FAIL ${fails.length} / SKIP ${skips.length}`)
}
  process.exit(fails.length === 0 ? 0 : 1)
}
