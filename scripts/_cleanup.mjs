import fs from 'node:fs'
import path from 'node:path'

// ---- 必留清单：被 code/test/scripts 引用，或作为设计基线/当前交付物 ----
const KEEP = new Set([
  // 设计基线（test/_doc.mjs 钉死 v3.2.8；core-contract 直接读根目录该文件）
  '心智系统-总体设计-v3.2.8.md',
  'MindCore-最小可运行版-只读设计-v4.1.md',
  'MindCore-v4.2-进程锁边界补充.md',
  'MindCore-实施前核查报告与任务书.md',
  '第一批任务书-v3.2-1A契约二次定稿.md',
  // 被 scripts 引用
  'docs/第一批-1A受控实施契约.md',
  'docs/冻结证据包-v1.5-2026-11-11.md',
  'docs/错误履历.md',
  'docs/审计第二阶段材料.md',
  // 被 test/independent 引用
  'docs/三态判定-接口与迁移方案-v1.md',
  'docs/final-audit.md',
  // 当前 mindcore 交付物
  'docs/mindcore-v1-总报告.md',
  'docs/mindcore-v1-交付说明与风险.md',
  'docs/mindcore-v1-使用说明.md',
  'docs/mindcore-v1-验收证据.md',
  'docs/mindcore-v1-系统测试记录.md',
  'docs/mindcore-v1-核验单-第4轮.md',
])

const removed = []
const kept = []

// 根目录
for (const f of ['心智系统-总体设计-v3.2.6.md', '心智系统-总体设计-v3.2.7.md', 'evidence-audit-bundle.md']) {
  if (fs.existsSync(f)) { fs.rmSync(f); removed.push(f) }
}

// docs/ 下的 .md / .json / .txt / .log
const docsDir = 'docs'
for (const name of fs.readdirSync(docsDir)) {
  const rel = `${docsDir}/${name}`
  const full = path.join(docsDir, name)
  if (!fs.statSync(full).isFile()) { kept.push(rel + ' (目录，保留)'); continue }
  if (KEEP.has(rel)) { kept.push(rel); continue }
  fs.rmSync(full)
  removed.push(rel)
}

console.log(JSON.stringify({
  removedCount: removed.length,
  keptCount: kept.length,
  kept: kept,
  removedSample: removed.slice(0, 10),
  removedTail: removed.slice(-5),
}, null, 2))
