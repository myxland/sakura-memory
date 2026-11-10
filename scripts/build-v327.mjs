// 由 R1–R4 在 v3.2.6 上生成 v3.2.7（权威文档 v3.2.6 保持不动）
import fs from 'node:fs'
const IS_MAIN = (() => {
  try { return process.argv[1] !== undefined && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url)) } catch { return false }
})()
if (!IS_MAIN) {
  // 🚨 被 import 时**绝不写文件**：判据有用 walkJs() 遍历全仓 import *.mjs 的（batch2-strength），
  // 本脚本顶层 writeFileSync 会在"跑判据"时顺手重写设计文档 —— 属"判据有副作用"，必须挡住。
} else {


const SRC = '心智系统-总体设计-v3.2.6.md'
const DST = '心智系统-总体设计-v3.2.7.md'
let t = fs.readFileSync(SRC, 'utf8')
const applied = []

function rep(label, from, to, expect = 1) {
  const n = t.split(from).length - 1
  if (n !== expect) { console.log(`SKIP ${label}: 命中 ${n} 次（期望 ${expect}）`); return }
  t = t.replace(from, to)
  applied.push(label)
  console.log(`OK   ${label}`)
}

// ── R1：§9.1 增列第 14 个内部方法 memory.maintain(nowMs)
rep('R1 §9.1 方法表加一行',
  '| `memory.consolidate(kind)` | micro/replay/schema | `{processed, skipped, published}` |',
  '| `memory.consolidate(kind)` | micro/replay/schema | `{processed, skipped, published}` |\n'
  + '| `memory.maintain(nowMs)` | nowMs（逻辑时刻，必填；禁止读墙钟） | `{at, nowMs, checked, transitioned{dormant[],archived[]}, embeddingsMissing, weakest[], pack, steps[], degraded[], ok}`（**v3.2.7 新增，见 §9.1.1**） |')

rep('R1 §9.1.1 契约小节',
  '**`memory.restore` 的定位（R19 已裁决）**：计入内部方法（共 13 个），**不自动成为 Agent 工具**。',
  '#### 9.1.1 `memory.maintain(nowMs)`（v3.2.7 新增，第 14 个方法）\n\n'
  + '**定位**：宿主调度的**维护入口**。不计入 §9.1 原有的 13 个方法编号，也不进"稳定公开"三档（Q4 裁决）。\n'
  + '**新增理由**：§5.3 衰减、§5.7 生命周期转换、§5.7 归档分层在运行期原先没有调用者，"会淡"只在纯函数里成立。\n\n'
  + '**做什么（只做调度，算法留在原模块）**：\n'
  + '1. 取 `active`/`dormant` 候选；\n'
  + '2. 按 `nowMs` **计算**强度（只读，不回写 `memory_strength`——衰减仍是"读时计算"）；\n'
  + '3. 判定应在生命周期状态；4. 执行转换（每次写 `memory_events`）；\n'
  + '5. 新归档条目写 pack 并校验；6. 报告向量缺口 `embeddingsMissing`（**只报不代算**，补算入口是异步的 `embedding.backfill`）；\n'
  + '7. 维护状态写 `state_kv`；8. 返回诊断。\n\n'
  + '**幂等**：`idempotent: true`，但**不要求** `idempotency_key`——同一 db + 同一 `nowMs` 重复执行结果确定，且不产生重复生命周期事件。\n'
  + '**时钟**：必须由调用方给 `nowMs`；缺失 → `VALIDATION_ERROR`。\n'
  + '**失败语义**：部分失败 → `CONTEXT_BUILD_FAILED` 并带 `details`，**不得报假成功**。\n'
  + '**不做**：不改 `memory_strength`、不重写原始证据、不把"自动召回"当强化、不自行启动后台定时器（调度归宿主）。\n\n'
  + '**`memory.restore` 的定位（R19 已裁决）**：计入内部方法（共 13 个），**不自动成为 Agent 工具**。')

// ── R2：§5.8.6 清除旧开关名（doc:800）
rep('R2 doc:800 旧开关名清除',
  '> 只用一个 `lifecycle_transitions_enabled=false` 会产生两种读法：',
  '> 若把"重放历史事件"与"用当前算法重算"合成一个开关，会产生两种读法：')

// ── R3：§15.B 三条从"待落地"改 executed
rep('R3 §15.B 第 17 行',
  '| 17 | 衰减锚点 = `max(created_at, last_reinforced_at)`（R25） | 代码仍用 `last_access_at` |',
  '| 17 | 衰减锚点 = `max(created_at, last_reinforced_at)`（R25） | executed（`decay.decayAnchorMs`；`last_access_at` 零读取点） |')
rep('R3 §15.B 第 18 行',
  '| 18 | 生命周期双参数 `replay_*` / `simulate_*`（R26） | 代码仍是单一开关 |',
  '| 18 | 生命周期双参数 `replay_*` / `simulate_*`（R26） | executed（`eval.LIFECYCLE_FLAGS`；旧单开关零残留，§12.6 #20 守） |')
rep('R3 §15.B 第 12 行',
  '| 12 | `last_user_accessed_at` 判定（§4.4：actor + access_source） | `actor` 字段不存在 |',
  '| 12 | `last_user_accessed_at` 判定（§4.4：actor + access_source） | executed（`events.recordAccess` + `api.memory.query` 按名单打点） |')

// ── R4：§16.4 三处裸编号补 V322- 前缀
rep('R4 §16.4 P1-10', '| P1-10 | 状态事件 |', '| V322-P1-10 | 状态事件 |')
rep('R4 §16.4 P1-11', '| P1-11 | 反馈循环 |', '| V322-P1-11 | 反馈循环 |')
rep('R4 §16.4 P1-12', '| P1-12 | detail |', '| V322-P1-12 | detail |')

// ── 版本头（只改首行版本标识，不动其余）
rep('版本头',
  '| 版本 | **v3.2.6**（R23 `hasValidHit` / R24 §12.6 扩项 / **R25–R27 三条 P0**：衰减锚点分离、生命周期重放拆分、G2 逐条聚合；§12.6 现为 24 项） ',
  '| 版本 | **v3.2.7**（在 v3.2.6 基础上合并 R1–R4：§9.1 新增第 14 个方法 `memory.maintain`、§5.8.6 旧开关名清除、§15.B 台账三条转 `executed`、§16.4 裸编号补 `V322-` 前缀） ')

// H1 也要改（否则文档自称 v3.2.6，而文件叫 v3.2.7 —— 5 处"版本钉"断言会靠旧字面量假绿）
rep('H1 版本行',
  '# 心智系统 · 总体设计 v3.2.6（一致性修订版）',
  '# 心智系统 · 总体设计 v3.2.7（一致性修订版；R1–R4 已合并）')

  fs.writeFileSync(DST, t)
  console.log('\n已应用:', applied.length, '条 →', DST)
}
