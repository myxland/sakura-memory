#!/usr/bin/env node
/**
 * 生成 F1/F2 契约与逐表审计文档（§16.4-1 / §16.4-2）。
 *
 * - F1：METHODS 每个方法 × 六项契约（输入 / 输出 / 主要错误码 / 副作用 / 权限 / 幂等）；
 * - F2：schema.sql 每张表 × 五项（用途 / 写入方 / 读取方 / 敏感级别 / 生命周期），
 *   写入方与读取方由代码扫描得出（INSERT/UPDATE 与 FROM/JOIN 的文件名），不是手填。
 *
 * 用法：node scripts/gen-f1f2.mjs [--out <file>]
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { METHODS } from '../lib/api.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const OUT = (() => {
  const i = process.argv.indexOf('--out')
  return i > 0 ? path.resolve(process.argv[i + 1]) : path.join(repo, 'F1-F2-契约与逐表审计.md')
})()

// ── F1：21 方法 ──────────────────────────────────────────────
const F1 = {
  'memory.remember': { input: 'text（必填）, gist, quote, sensitivity, factKey, value, person, approved, idempotencyKey', output: '{accepted, id, merged, superseded, commit_seq, receipt}', errors: 'VALIDATION_ERROR / APPROVAL_REQUIRED / MEMORY_CONFLICT / VERSION_CONFLICT / DATABASE_BUSY', side: 'memories + memory_fts + 事件流 + write_idempotency；挂 person_memories', auth: '写（requireWrite）', idem: '内容哈希派生幂等键；同内容重复写返回同一条' },
  'memory.import': { input: 'text | file, preview, mode(A/B1/B2), ack, cardId, localFallback', output: '导入报告（读入/跳过/候选/丢弃原因/未迁移清单）', errors: 'DISTILLER_REQUIRED / ALREADY_HAS_ORIGIN / PREVIEW_REQUIRED', side: 'seed 片段 + 隔离候选（review=quarantined）+ 事件', auth: '写', idem: '否（一次导入单次执行；重复导入靠 already_has_origin 拦）' },
  'memory.onboard': { input: 'name, address, plan（A/B）, taboos, agreements', output: '{identity, seeds, report}', errors: 'MISSING_FIELD / ALREADY_ONBOARDED', side: '首启种子、身份字段、宪法/人格文档', auth: '写（admin）', idem: '是（已 onboard 拒绝重入）' },
  'memory.recall': { input: 'query, k, personId, cardId, contextCue, weakEnabled', output: '{hits, injected, trace, gated}', errors: '无（门禁不召回即返回空）', side: 'access_log（读计入）+ trace 由 turn 写', auth: '读', idem: '只读' },
  'memory.correct': { input: 'id, text, evidence, nowMs', output: '{old_id, new_id, status}', errors: 'NOT_FOUND / APPROVAL_REQUIRED / VALIDATION_ERROR', side: '旧条 superseded + 新条 + memory_events + 事件', auth: '写', idem: '否（每次产生新条，靠 evidence 追溯）' },
  'memory.forget': { input: 'id, hard(bool)', output: '{outcome, jobId?}', errors: 'NOT_FOUND', side: 'ledger + memory_events + deletion_jobs（hard）', auth: '写', idem: 'hard 二次 → NOT_FOUND' },
  'memory.restore': { input: 'id', output: '{outcome}', errors: 'NOT_FOUND / NOT_ARCHIVED', side: 'lifecycle → active + 事件', auth: '写', idem: '否（状态机幂等，重复调用报 NOT_ARCHIVED）' },
  'memory.query': { input: 'owner, scope, personId, limit, includeArchived', output: '{items}', errors: '无', side: '无（只读）', auth: '读', idem: '只读' },
  'memory.consolidate': { input: 'nowMs, dryRun?', output: '合并/归档报告', errors: 'DATABASE_BUSY', side: '合并重复条 + 事件', auth: '写', idem: '否（按当时数据计算）' },
  'memory.maintain': { input: 'nowMs', output: '衰减/归档报告', errors: 'DATABASE_BUSY', side: 'strength/lifecycle + 事件', auth: '写', idem: '否（按时间推进）' },
  'memory.withdraw': { input: 'id, reason, evidence', output: '{outcome}', errors: 'NOT_FOUND / POLICY_DENIED', side: '账本 revoke + anchor + 事件', auth: '写', idem: '否（账本逐次追加）' },
  'memory.reauthorize': { input: 'id, reason', output: '{outcome}', errors: 'NOT_FOUND / NOT_WITHDRAWN', side: '账本 reauthorize + anchor', auth: '写', idem: '否（账本逐次追加）' },
  'persona.get': { input: '{}', output: '{traits, views, stage, doc, budget}', errors: '无', side: '无（派生只读）', auth: '读', idem: '只读' },
  'persona.refresh': { input: '{}', output: '重算后的视图/阶段', errors: 'DATABASE_BUSY', side: 'derived 实体重算（可重建）', auth: '写', idem: '是（同输入同输出）' },
  'presence.status': { input: '{}', output: '{energy, band, allowed, window, cooldown}', errors: '无', side: '无', auth: '读', idem: '只读' },
  'presence.set': { input: 'enabled, threshold, window 等', output: '生效后的在场配置', errors: 'VALIDATION_ERROR / POLICY_DENIED', side: 'state_kv + audit_logs', auth: '写', idem: '是（覆盖式）' },
  'self.promise': { input: 'text, dueAt, evidence', output: '{id, state}', errors: 'VALIDATION_ERROR', side: 'promises + 事件 promise', auth: '写', idem: '否（每次一条）' },
  'self.promises': { input: 'state, open, limit', output: '{items, summary}', errors: '无', side: '无', auth: '读', idem: '只读' },
  'self.settlePromise': { input: 'id, state(kept/broken/dropped)', output: '{id, from, to}', errors: 'VALIDATION_ERROR', side: 'promises 状态 + 审计 + 事件', auth: '写', idem: '否（状态机，重复结算报错）' },
  'self.report': { input: '{}', output: '{stage, constitution, projections, ledger, health}', errors: '无', side: '无', auth: '读', idem: '只读' },
  health: { input: 'tier(L0/L1/L2), diagnose, anchorPath', output: '{ok, checks, budget, diagnose?}', errors: '无（诊断也返回 ok）', side: '自检报告；diagnose 只读', auth: '读', idem: '只读' },
}

// ── F2：用途 / 敏感级别 / 生命周期（人工审计结论）───────────
const F2 = {
  events_index: { use: '事件流的派生索引（类型/时间/引用/哈希）', sens: '低（无正文）', life: '随事件流；可重建' },
  meta: { use: '库级元数据（版本/上次提交/容量告警）', sens: '低', life: '覆盖写；随库' },
  ops: { use: '写入幂等/操作日志（提交顺序）', sens: '低', life: '随库；可清老记录' },
  memories: { use: 'L-Sem 主表（正文/证明/生命周期/敏感级别）', sens: '高（正文加密字段）', life: 'active→dormant→archived；hard 删除不可恢复' },
  memory_vectors: { use: '向量（可重建）', sens: '中（向量可反演）', life: '随记忆；可重建' },
  memory_events: { use: '记忆状态机历史', sens: '低（只记状态）', life: '只追加' },
  access_log: { use: '召回/读取访问记录', sens: '低（不记正文）', life: '可轮转' },
  audit_logs: { use: '策略/审批/拒绝审计', sens: '低（不记正文）', life: '只追加' },
  deletion_jobs: { use: '硬删除任务（墓碑）', sens: '低', life: '终态；删正文后仍留墓碑' },
  approval_requests: { use: '需确认的写入/外发审批', sens: '中（引用记忆 id）', life: '到期/用后失效' },
  quarantine: { use: '低显著候选隔离', sens: '中', life: '巩固或过期丢弃' },
  constitution: { use: '宪法版本（locked）', sens: '高（身份）', life: '只追加版本；不覆盖' },
  persona_versions: { use: '人格文档版本', sens: '中', life: '版本追加' },
  traits: { use: '19 维特质当前值/弧线/注入开关', sens: '中', life: '覆盖写；trait_history 留痕' },
  trait_history: { use: '漂移历史（可回滚）', sens: '中', life: '只追加' },
  state_kv: { use: '在场/心情/成长等状态', sens: '低', life: '覆盖写' },
  persons: { use: '人物档案（owner/关系角色/别名）', sens: '高（人物档案）', life: '可归档；删除清关联（owner 不可删）' },
  person_facts: { use: '人物事实（current/superseded + quote）', sens: '高', life: 'supersede 留历史；随人物删' },
  person_memories: { use: '人物↔记忆关联', sens: '低（关联）', life: '随人物/记忆删' },
  self_claims: { use: '规矩/疤/立场等自我主张', sens: '高', life: 'revise 撤销；只追加' },
  milestones: { use: '成长阶段里程碑', sens: '中', life: '只追加' },
  narratives: { use: '跨会话叙事（自传摘要）', sens: '中', life: '版本化' },
  intentions: { use: '未完成的意图/线索', sens: '中', life: '完成或过期' },
  context_snapshots: { use: '装配快照（prefix/tail 哈希）', sens: '低', life: '可重建' },
  evaluation_runs: { use: '评测运行记录（发布门）', sens: '低', life: '保留最近 N 次' },
  policy_versions: { use: '策略版本登记', sens: '低', life: '只追加' },
  parameter_versions: { use: '参数版本登记（可回放）', sens: '低', life: '只追加' },
  side_effect_ops: { use: '外发副作用台账（幂等/撤销）', sens: '低', life: '只追加' },
  promises: { use: '承诺（open/kept/broken/dropped）', sens: '中', life: '状态机；到期结算' },
  candidate_queue: { use: '回合候选写队列（§5.2 提交顺序）', sens: '低', life: '提交后清空' },
  write_idempotency: { use: '写入幂等键（G-Write）', sens: '低', life: '随写入增长；可按时间清' },
  traces: { use: '回合 trace（不存原文）', sens: '低', life: '可 purge/export' },
  identity_imports: { use: '身份导入候选（待审/已批/已拒）', sens: '高（身份包）', life: '终态；可清' },
  person_impressions: { use: '人物印象当前值（5 维）', sens: '高', life: '覆盖写；log 留痕' },
  person_impression_log: { use: '印象预算账（30 天）', sens: '中', life: '可轮转' },
  person_episodes: { use: '共同经历', sens: '高', life: '随人物删' },
  learning_sources: { use: '学习来源（URL/哈希）', sens: '低（哈希，不存正文）', life: '可保留/清理' },
  learning_candidates: { use: '学习候选（隔离/稳定/提升）', sens: '中（引用原文片段）', life: '稳定后提升或丢弃' },
  learning_candidate_sources: { use: '候选↔来源去重（巩固判据）', sens: '低', life: '随候选' },
  interests: { use: '兴趣（权重/证据）', sens: '中', life: '候选→active→retired' },
  habits: { use: '习惯累计（kind/key/count）', sens: '中', life: '累计更新' },
}

// ── 扫描代码里每张表的写入方 / 读取方 ───────────────────────
const skipDirs = new Set(['node_modules', '.git', 'test', 'scripts'])
function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (skipDirs.has(ent.name)) continue
      walk(path.join(dir, ent.name), out)
    } else if (ent.name.endsWith('.js') && ent.name !== 'client.js') {
      out.push(path.join(dir, ent.name))
    }
  }
  return out
}
const files = walk(repo)
const sources = files.map((f) => ({ f: path.relative(repo, f), text: fs.readFileSync(f, 'utf8') }))
const schema = fs.readFileSync(path.join(repo, 'lib', 'db', 'schema.sql'), 'utf8')
const tables = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z_]+)/g)].map((m) => m[1])

const writersOf = (table) => {
  const re = new RegExp(`(INSERT\\s+(OR\\s+\\w+\\s+)?INTO|UPDATE)\\s+${table}\\b`, 'i')
  return sources.filter((s) => re.test(s.text)).map((s) => s.f)
}
const readersOf = (table) => {
  const re = new RegExp(`(FROM|JOIN)\\s+${table}\\b`, 'i')
  return sources.filter((s) => re.test(s.text)).map((s) => s.f)
}

const missingF1 = METHODS.filter((m) => !F1[m])
const missingF2 = tables.filter((t) => !F2[t])
if (missingF1.length || missingF2.length) {
  console.error('缺少条目：F1', missingF1, 'F2', missingF2)
  process.exit(1)
}

const esc = (s) => String(s).replace(/\|/g, '\\|')
const lines = []
lines.push('# F1 / F2 契约与逐表审计（§16.4-1 / §16.4-2）', '')
lines.push(`> 生成时间：${new Date().toISOString()}；方法 ${METHODS.length} 个，表 ${tables.length} 张。`)
lines.push('> F2 的「写入方 / 读取方」由代码扫描得出（正则匹配 INSERT/UPDATE 与 FROM/JOIN），`只写不读` 是真实的扫描结论。', '')
lines.push('## F1 · 方法契约（' + METHODS.length + '）', '')
lines.push('| 方法 | 输入 | 输出 | 主要错误码 | 副作用 | 权限 | 幂等 |')
lines.push('|---|---|---|---|---|---|---|')
for (const m of METHODS) {
  const r = F1[m]
  lines.push(`| \`${m}\` | ${esc(r.input)} | ${esc(r.output)} | ${esc(r.errors)} | ${esc(r.side)} | ${esc(r.auth)} | ${esc(r.idem)} |`)
}
lines.push('')
lines.push('## F2 · 逐表审计（' + tables.length + '）', '')
lines.push('| 表 | 用途 | 写入方 | 读取方 | 敏感级别 | 生命周期 |')
lines.push('|---|---|---|---|---|---|')
for (const t of tables) {
  const r = F2[t]
  const w = writersOf(t)
  const rd = readersOf(t)
  lines.push(
    `| \`${t}\` | ${esc(r.use)} | ${w.length ? w.join(', ') : '未见写入'} | ${rd.length ? rd.join(', ') : '只写不读'} | ${esc(r.sens)} | ${esc(r.life)} |`,
  )
}
lines.push('')
const unused = tables.filter((t) => !writersOf(t).length)
const writeOnly = tables.filter((t) => writersOf(t).length && !readersOf(t).length)
lines.push('## 差异与待办（审计发现）', '')
lines.push('### 未被任何代码引用的表（' + unused.length + '）', '')
if (unused.length === 0) lines.push('- 无。')
else {
  for (const t of unused) lines.push(`- \`${t}\`：schema 里存在，但当前 lib 里没有读写引用 → 死表，需决定实现或删除。`)
}
lines.push('')
lines.push('### 只写不读的表（' + writeOnly.length + '）', '')
if (writeOnly.length === 0) lines.push('- 无。')
else {
  for (const t of writeOnly) lines.push(`- \`${t}\`：有写入但当前代码没有 FROM/JOIN；先确认为只用于审计还是缺调用方。`)
}
lines.push('')
lines.push('## 说明', '')
lines.push('- F1 的输入/输出以 `lib/api.js` 当前实现为准；错误码是方法可能抛出的主要集合，不排除组合场景。')
lines.push('- F2 的写入方/读取方是**文件名级**扫描结论，不区分具体函数路径；`只写不读` 表示当前代码里没有 FROM/JOIN 该表。')
lines.push('- 敏感级别按「是否含可还原正文/身份/人物信息」划分：高 = 含正文或身份，中 = 可推断，低 = 不含。')
lines.push('')
fs.writeFileSync(OUT, lines.join('\n'))
console.log(`已生成 ${OUT}`)
console.log(`F1 ${METHODS.length} 个方法 / F2 ${tables.length} 张表`)
const onlyWrite = tables.filter((t) => writersOf(t).length && !readersOf(t).length)
console.log('只写不读：', onlyWrite.join(', ') || '（无）')
const noWriter = tables.filter((t) => !writersOf(t).length)
console.log('未见写入：', noWriter.join(', ') || '（无）')
