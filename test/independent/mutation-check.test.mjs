#!/usr/bin/env node
/**
 * 独立性变异检验（mutation check）—— v89。
 *   v1：判据 = 实现者自己写的 7 个测试（B 级）
 *   v2：判据改为 A 级契约测试；变异搬进 %TEMP% 沙箱，绝不碰工作区
 *   v3：新增 22 个 META 变异体，专攻"标注体系 / 待批台账 / 交叉锚 / 双向集合 / 生命周期边界"，
 *       并支持"协同修改"（同一变异体同时改设计文档与实现，用来打交叉锚）
 *   v4：新增 20 个，专攻"这两轮新加的机制本身"：docAnchor 锚到别处、id 对调/重复、
 *       batch 与 id 前缀自洽性、标注正反向、五个枚举逐个少值、0.45/180/270/∞ 等整点边界
 *   v89：新增 5 个靶，专攻 **V（向量）/ G（图）两路新接的通道**：V 的输入准备（queryVector /
 *       memory_embeddings）、坏向量行、候选侧零向量、G 的种子集合、graphHops 的"参数 0 / 组装 1 跳"。
 *       同时改判定口径：killed 只算**相对对照组新增**的红（见下方「对照组」）。
 *
 * ── 对照组（v89 口径，写死在这里，别再退回"fail>0 即 killed"）───────────────
 * 为什么：仓库里随时可能有**别人正在修**的既有红。若按"A 级 fail > 0 就算 killed"，
 * 这些既有红会给**每一个**变异体白送一个 killed —— 数字整体失真，而且把"这批本来就有洞"
 * 读成"变异体被抓住了"。所以：
 *   · 每批先跑一次**未改坏**的沙箱，把红项登记为对照组（每批只跑一次，写在变异之前）；
 *   · killed = 相对对照组**新增**的红（或新增的崩溃）；对照组红项原样打印出来供核对；
 *   · 基线（批 1/2）不再要求全绿；但"一条断言都没跑"（崩溃/路径错）仍中止——那不是红，是没跑。
 * 对照组实测值（2026-11-10 14:3x，v3.2.7 文档 + 沙箱排除 models）：
 *   · 批 1 = **495/0**（core-contract 385 + persona-contract 110）
 *   · 批 2 = **328/0**
 *   · 批 5 = **496/0**（prefix + assembly；M-1 / M-1b 因 models 未随沙箱复制而 skip）
 * 14:2x 时这三批**并不是**全绿：`batch2-strength` 的「源码里不得读取 last_access_at」是**扫描误报**
 *   （扫到了 `scripts/build-v327.mjs` 里的字符串字面量，原作者加 stripStrings 修掉），
 *   `batch5-assembly` 的 `W-06b` 则因 `core/channels.js` 补了 `verified: false` 而转绿。
 *   两处都属**别人待修/已修**、不是本文件的靶引入的。对照组口径正是为"边跑边有人修"准备的：
 *   既有红登记、只算新增红，既不白捡 killed，也不会因别人修好而误判。
 * 单条轮实测（V2b / G1,G2，2026-11-10 14:26–14:29，与上面三条同一台机）：
 *   批 1 = **495/0** ｜ 批 2 = **328/0** ｜ 批 5 = **495/1（W-06b）→ 496/0**。
 *   头一跑还带 W-06b、第二跑就绿了（`core/channels.js` 快照 67c545e40e04 → 2bc949a9f121），批 2 的扫描误报也已绿
 *   —— 这两处刚好演示"对照组只算新增红"要挡的"边跑边有人修"。判据侧**没动**：A 级 18 份判据的合并哈希
 *   （`sha256("名字=哈希前12\n"` 按 A_SET 顺序拼接）两跑前后都 = **0cc88aa8ad5fa534**，数字变化不是判据漂移。
 * 沙箱排除 `models` 的后果：`models/` 不随沙箱复制 ⇒ batch5-assembly 的 **M-1 / M-1b 变成 skip**
 *   ⇒ 沙箱里批 5 = **496**（prefix 161 + assembly 335），真仓直跑 = **498**（prefix 161 + assembly 337），
 *   **全量跑（真仓、含 models）不受此影响**；只有单批/少数靶的沙箱跑才有这 2 条差。
 *
 * 判据：**只以 A 级为准**（实现者自己写的 7 个 B 级测试只作附加统计）。
 *   B 级与实现同源、易"自证"；A 级是独立按设计文档写的
 *   `next/test/independent/core-contract.test.mjs` 与 `persona-contract.test.mjs`。
 *   所以 survived **只表示"骗过 A 级"**，B 级绿不算通过。
 *
 * 做法：对设计文档 / 实现（代码 + DDL）做**单点改坏** → 跑 A 级 → 跑 B 级 → 无论结果如何复原。
 *   · killed(A)  = 相对对照组**新增**失败断言，或新增崩溃（含导入报错、DDL 建库失败）
 *   · A-miss     = A 级全绿（也就是"验收漏检"）
 *   · BOTH-MISS  = A 与 B 都全绿（真正需要补的洞）
 *   · invalid    = 目标串在该文件中不是"恰好 1 次"（变异没生效，不算通过）
 *   · retired    = 靶**已被修好**、find 串在文档/实现里已不存在（条目自带 `retired:` 说明）。
 *                  这种行为与 invalid 同形（命中 0 次），但性质相反：不是"变异没生效"，
 *                  是"缺陷已修，靶的目标不存在了"。所以它**不跑、不计入分母、不算 invalid**，
 *                  只在明细/汇总里单独列 `retired`；前置守卫（find 恰好 1 次）不再适用。
 *                  退役必须先证明"已有人守住同类缺陷"（正向断言），不能靠删靶降覆盖（方法论 74）。
 *
 * 隔离：**不碰工作区里的真文件**。脚本把 `mind-persona/next` 与设计文档整树复制到
 * `%TEMP%/dsh-mutcheck-*` 沙箱，所有变异只发生在沙箱副本上，跑完删沙箱。
 * 因此在别的会话同时改 `next/core/` 时也不会互相踩踏（v1 会）。
 * 沙箱内每个变异仍然：备份 → 改坏 → 跑测试 → **try/finally 复原** → 按字节校验。
 *
 * 本文件**不读取** `next/test/mutants.mjs`（被检验项目自带的变异脚本）。
 *
 * 用法：node next/test/independent/mutation-check.test.mjs
 * 退出码：0 = 全部被 A 级杀死；1 = 存在 A-miss / BOTH-MISS / invalid；2 = 前置失败或基线不绿。
 *   `retired` 不计分、不进退出码（0/1/2 三种都与它无关）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { loadPinnedDoc } from '../_doc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REAL_NEXT = path.resolve(HERE, '..', '..')          // …/mind-persona/next
/** 允许 --doc=<钉死文档路径> 覆盖（从副本/其它布局运行时必须显式传，别靠本机路径侥幸） */
const DOC_ARG = (process.argv.find((a) => a.startsWith('--doc=')) || '').slice(6)
const REAL_DOC = loadPinnedDoc().path // 统一走 test/_doc.mjs（沙箱里也能定位到钉死文档；--doc= 由它处理）
const DOC_NAME = path.basename(REAL_DOC)

const RUN_TIMEOUT_MS = 180_000

// ─────────────────────────────────────────────────────────────
// 变异体清单
//   kind: 'doc' = 改设计文档；'impl' = 改实现（代码或 DDL）
//   find 必须在该文件中**恰好出现 1 次**（否则记 invalid）。
//   带 `retired:` 的条目**不跑**：它表示靶已被修好、find 串已不存在，计分见文件头 `retired`。
//   含 \n 的目标串会按目标文件的实际行尾（CRLF/LF）自动适配。
// ─────────────────────────────────────────────────────────────
const MUTANTS = [
  // ══════════════════════════════════════════════════════════
  // 设计文档（20 个）
  // ══════════════════════════════════════════════════════════
  {
    id: 'DOC-01', kind: 'doc', file: 'doc',
    what: '§5.3 τ_eff 公式的 α 系数 0.6 → 0.7（S 保护项的强度）',
    find: '0.6·ln(1+S)', replace: '0.7·ln(1+S)',
  },
  {
    id: 'DOC-02', kind: 'doc', file: 'doc',
    what: '§5.3 衰减地板 0.02 → 0.03',
    find: '地板 0.02', replace: '地板 0.03',
  },
  {
    id: 'DOC-03', kind: 'doc', file: 'doc',
    what: '§5.3 半衰期表 episodic H=31 → 30',
    find: '| episodic | 31 |', replace: '| episodic | 30 |',
  },
  {
    id: 'DOC-04', kind: 'doc', file: 'doc',
    what: '§5.7 active→dormant 阈值 180 天 → 181 天',
    find: '≥180 天', replace: '≥181 天',
  },
  {
    id: 'DOC-05', kind: 'doc', file: 'doc',
    what: '§7.3 内容预算合计 2050 → 2060（算式与合计不再自洽）',
    find: '180 = 2050', replace: '180 = 2060',
  },
  {
    id: 'DOC-06', kind: 'doc', file: 'doc',
    what: '§5.1 显著性权重 .20·goal → .25·goal（五系数不再和为 1）',
    find: '.20·goal', replace: '.25·goal',
  },
  {
    id: 'DOC-07', kind: 'doc', file: 'doc',
    what: '§9.2 outbox 退避 1s→2s→4s → 1s→2s→8s',
    find: '1s→2s→4s', replace: '1s→2s→8s',
  },
  {
    id: 'DOC-08', kind: 'doc', file: 'doc',
    what: '§10.4 删除七步：把「缓存 → 备份」互换（步序被改坏）',
    find: '缓存 → 备份', replace: '备份 → 缓存',
  },
  {
    id: 'DOC-09', kind: 'doc', file: 'doc',
    what: '§7.4 快照字段清单里删掉 model（字段名缺失）',
    find: 'snapshot_id / model / ', replace: 'snapshot_id / ',
  },
  {
    id: 'DOC-10', kind: 'doc', file: 'doc',
    what: '§6.4 九维 appraisal：expectedness → expectation（维名被改）',
    find: 'expectedness', replace: 'expectation',
  },
  {
    id: 'DOC-11', kind: 'doc', file: 'doc',
    what: '§9.3 公共码 DATABASE_BUSY 的 HTTP 503 → 500（错误码映射）',
    find: '| `DATABASE_BUSY` | 503 | 可 |', replace: '| `DATABASE_BUSY` | 500 | 可 |',
  },
  {
    id: 'DOC-12', kind: 'doc', file: 'doc',
    what: '§6.5 关系 familiarity 每次增量 +0.01 → +0.02',
    find: '| 熟悉 familiarity | +0.01 / 互动 |', replace: '| 熟悉 familiarity | +0.02 / 互动 |',
  },

  // ── v2 新增：专攻 A 级（成对数字只改一个 / 同事实写两处）──
  {
    id: 'DOC-13', kind: 'doc', file: 'doc',
    what: '§5.6.2 准入绝对下限 0.05 → 0.06（§11 的 absFloor 仍是 .05，成对数字只改一处）',
    find: 'max( 0.30 · top1_rel_norm , 0.05 )', replace: 'max( 0.30 · top1_rel_norm , 0.06 )',
  },
  {
    id: 'DOC-14', kind: 'doc', file: 'doc',
    what: '§6.4 四闸「迟滞 × 1.3 才覆盖」→ × 1.4（§11 仍写 迟滞 ×1.3）',
    find: '× 1.3 才覆盖', replace: '× 1.4 才覆盖',
  },
  {
    id: 'DOC-15', kind: 'doc', file: 'doc',
    what: '§6.4 四闸「破门 强度 ≥ 0.35」→ ≥ 0.45（§11 仍写 破门 .35）',
    find: '强度 ≥ 0.35', replace: '强度 ≥ 0.45',
  },
  {
    id: 'DOC-16', kind: 'doc', file: 'doc',
    what: '§6.5 closeness 冲突扣减 −0.05 → −0.04（同一行还有 +0.02，只改一个）',
    find: '−0.05 冲突', replace: '−0.04 冲突',
  },
  {
    id: 'DOC-17', kind: 'doc', file: 'doc',
    what: '§5.7 dormant→archived「再 ≥90 天」→ 91 天（与 180 成对）',
    find: '再 ≥90 天', replace: '再 ≥91 天',
  },
  {
    id: 'DOC-18', kind: 'doc', file: 'doc',
    what: '§6.4 情绪方向表 anger 的 stress 由 + 改 0（唯一方向表的单元格）',
    find: '| anger | − | + | + | 0 | + | − |', replace: '| anger | − | + | 0 | 0 | + | − |',
  },
  {
    id: 'DOC-19', kind: 'doc', file: 'doc',
    what: '§7.2 动态偏好 ≤180 字 → ≤170 字（§7.3 算式仍用 180，同事实写两处）',
    find: '| **≤180 字** |', replace: '| **≤170 字** |',
  },
  {
    id: 'DOC-20', kind: 'doc', file: 'doc',
    what: '§12.2 召回目标 ≥620/714 → ≥621/714',
    find: '≥620/714', replace: '≥621/714',
  },

  // ══════════════════════════════════════════════════════════
  // 实现（25 个）
  // ══════════════════════════════════════════════════════════
  {
    id: 'IMPL-01', kind: 'impl', file: 'values',
    what: 'values.js 半衰期 semantic 277 → 300',
    find: 'semantic: 277,', replace: 'semantic: 300,',
  },
  {
    id: 'IMPL-02', kind: 'impl', file: 'values',
    what: 'values.js 衰减 α 0.6 → 0.5',
    find: 'alpha: 0.6,', replace: 'alpha: 0.5,',
  },
  {
    id: 'IMPL-03', kind: 'impl', file: 'values',
    what: 'values.js 强化增益 gain 0.45 → 0.40',
    find: 'gain: 0.45,', replace: 'gain: 0.40,',
  },
  {
    id: 'IMPL-04', kind: 'impl', file: 'values',
    what: 'values.js 预算 prefs 180 → 170（七项之和 ≠ 2050）',
    find: 'prefs: 180,', replace: 'prefs: 170,',
  },
  {
    id: 'IMPL-05', kind: 'impl', file: 'values',
    what: 'values.js 显著性权重 goal 0.20 → 0.25（和 ≠ 1）',
    find: 'goal: 0.20,', replace: 'goal: 0.25,',
  },
  {
    id: 'IMPL-06', kind: 'impl', file: 'values',
    what: 'values.js 成长弧线演化带 ±5 → ±4',
    find: 'export const GROWTH_ARC_BAND = 5', replace: 'export const GROWTH_ARC_BAND = 4',
  },
  {
    id: 'IMPL-07', kind: 'impl', file: 'values',
    what: 'values.js USER_ACCESS_SOURCES 里塞入 admin_view（§4.4：管理员代看不记）',
    find: "export const USER_ACCESS_SOURCES = ['explicit_query', 'user_detail_view', 'timeline_view']",
    replace: "export const USER_ACCESS_SOURCES = ['explicit_query', 'user_detail_view', 'timeline_view', 'admin_view']",
  },
  {
    id: 'IMPL-08', kind: 'impl', file: 'values',
    what: 'values.js 事件类型 turn.ended → turn.end（枚举值被改）',
    find: "'turn.ended',", replace: "'turn.end',",
  },
  {
    id: 'IMPL-09', kind: 'impl', file: 'schema',
    what: 'DDL traits.value 上界 CHECK ≤100 → ≤1000（0–100 分制被放开）',
    find: 'CHECK (value >= 0 AND value <= 100)', replace: 'CHECK (value >= 0 AND value <= 1000)',
  },
  {
    id: 'IMPL-10', kind: 'impl', file: 'schema',
    what: 'DDL habit_events 幂等键 (habit_id, period_start) 里加 kind（幂等键列被改）',
    find: 'UNIQUE (habit_id, period_start)', replace: 'UNIQUE (habit_id, period_start, kind)',
  },
  {
    id: 'IMPL-11', kind: 'impl', file: 'schema',
    what: 'DDL cloud_policy 派生触发器：sensitive → confirm 改成 sensitive → allow',
    find: "     SET cloud_policy = CASE NEW.sensitivity\n" +
      "                          WHEN 'normal' THEN 'allow'\n" +
      "                          WHEN 'personal' THEN 'redact'\n" +
      "                          WHEN 'sensitive' THEN 'confirm'",
    replace: "     SET cloud_policy = CASE NEW.sensitivity\n" +
      "                          WHEN 'normal' THEN 'allow'\n" +
      "                          WHEN 'personal' THEN 'redact'\n" +
      "                          WHEN 'sensitive' THEN 'allow'",
  },
  {
    id: 'IMPL-12', kind: 'impl', file: 'errors',
    what: 'errors.js DATABASE_BUSY 的 HTTP 503 → 500（错误码映射）',
    find: 'DATABASE_BUSY:       { http: 503', replace: 'DATABASE_BUSY:       { http: 500',
  },
  {
    id: 'IMPL-13', kind: 'impl', file: 'errors',
    what: 'errors.js 原因码 QUOTE_NOT_IN_SOURCE 由 EXTRACTION_INVALID 改挂 VALIDATION_ERROR',
    find: "QUOTE_NOT_IN_SOURCE:      'EXTRACTION_INVALID',",
    replace: "QUOTE_NOT_IN_SOURCE:      'VALIDATION_ERROR',",
  },
  {
    id: 'IMPL-14', kind: 'impl', file: 'decay',
    what: 'decay.js τ_eff 里把 α 项乘 0（S 保护项失效，公式被改坏）',
    find: '(1 + alpha * Math.log1p(sStrength))', replace: '(1 + 0 * Math.log1p(sStrength))',
  },
  {
    id: 'IMPL-15', kind: 'impl', file: 'decay',
    what: 'decay.js "首次强化"判定恒为 false（S 首次 +1 不再可达）',
    find: 'const isFirst = lastReinforcedMs === 0', replace: 'const isFirst = false',
  },

  // ── v2 新增：表结构联动 / 枚举 / 同事实两处 / 生命周期分支 ──
  {
    id: 'IMPL-16', kind: 'impl', file: 'schema',
    what: 'DDL memory_relations.relation 去掉 NOT NULL（"只要求非空"被放宽成可空）',
    find: '  relation       TEXT NOT NULL,', replace: '  relation       TEXT,',
  },
  {
    id: 'IMPL-17', kind: 'impl', file: 'schema',
    what: 'DDL audit_logs.detail ≤512 → ≤5120（"审计不得存正文"的兜底被放宽）',
    find: 'length(detail) <= 512', replace: 'length(detail) <= 5120',
  },
  {
    id: 'IMPL-18', kind: 'impl', file: 'schema',
    what: 'DDL approval_requests 绑定列 action_hash → action_digest（§10.1 七项绑定的列名被改）',
    find: 'action_hash', replace: 'action_digest',
  },
  {
    id: 'IMPL-19', kind: 'impl', file: 'schema',
    what: "DDL outbox.status 里去掉 'processing'（枚举成员被删）",
    find: "CHECK (status IN ('pending','processing','done','dead'))",
    replace: "CHECK (status IN ('pending','done','dead'))",
  },
  {
    id: 'IMPL-20', kind: 'impl', file: 'schema',
    what: 'DDL 删除作业 INSERT 触发器里去掉 \'cache\' 键（七步键集被收窄）',
    find: 'trg_deletion_steps_keys_ins\nBEFORE INSERT ON deletion_jobs\nWHEN EXISTS (\n' +
      '  SELECT 1 FROM json_each(NEW.steps_json)\n' +
      "   WHERE key NOT IN ('raw','summary','fts','vector','cache','backup','relations')\n)",
    replace: 'trg_deletion_steps_keys_ins\nBEFORE INSERT ON deletion_jobs\nWHEN EXISTS (\n' +
      '  SELECT 1 FROM json_each(NEW.steps_json)\n' +
      "   WHERE key NOT IN ('raw','summary','fts','vector','backup','relations')\n)",
  },
  {
    id: 'IMPL-21', kind: 'impl', file: 'schema',
    what: 'DDL traits 注入联动：去掉 rules_count ≥ 3 条件（只看 enabled）',
    find: 'CHECK (injection_enabled = 0 OR (enabled = 1 AND rules_count >= 3))',
    replace: 'CHECK (injection_enabled = 0 OR (enabled = 1))',
  },
  {
    id: 'IMPL-22', kind: 'impl', file: 'schema',
    what: 'DDL cloud_policy 的 CHECK 派生式：normal → allow 改成 normal → redact',
    find: '                             AND cloud_policy = CASE sensitivity\n' +
      "                                   WHEN 'normal' THEN 'allow'",
    replace: '                             AND cloud_policy = CASE sensitivity\n' +
      "                                   WHEN 'normal' THEN 'redact'",
  },
  {
    id: 'IMPL-23', kind: 'impl', file: 'schema',
    what: 'schema.sql 注释里的退避 1s→2s→4s 改成 8s（同一事实的第二处，与 values.js 冲突）',
    find: '-- §9.2：指数退避 1s→2s→4s，上限 5min',
    replace: '-- §9.2：指数退避 1s→2s→8s，上限 5min',
  },
  {
    id: 'IMPL-24', kind: 'impl', file: 'values',
    what: 'values.js EVAL_TARGET.recallTarget 620/714 → 621/714（§12.2 目标）',
    find: 'recallTarget: 620 / 714', replace: 'recallTarget: 621 / 714',
  },
  {
    id: 'IMPL-25', kind: 'impl', file: 'decay',
    what: 'decay.js 生命周期里 deleted 不再「只能显式离开」（会被时间算成 archived）',
    find: "if (st === 'superseded' || st === 'deleted' || st === 'archived') return st",
    replace: "if (st === 'superseded' || st === 'archived') return st",
  },

  // ══════════════════════════════════════════════════════════
  // 实现侧元数据（22 个）：标注体系 / 台账 / 交叉锚 / 双向集合 / 生命周期边界
  // ══════════════════════════════════════════════════════════
  {
    id: 'META-01', kind: 'impl', file: 'schema',
    what: '给**有文档出处**的枚举 memories.sensitivity 硬加【实现自设】（且不登记）',
    find: "  sensitivity         TEXT NOT NULL DEFAULT 'personal'\n" +
      "                      CHECK (sensitivity IN ('normal','personal','sensitive','restricted')),",
    replace: '  -- 【实现自设】误标：四值其实逐字来自 §4.5\n' +
      "  sensitivity         TEXT NOT NULL DEFAULT 'personal'\n" +
      "                      CHECK (sensitivity IN ('normal','personal','sensitive','restricted')),",
  },
  {
    id: 'META-05', kind: 'impl', file: 'schema',
    what: '【实现自设】注释挂到非枚举列 scope_type 上（孤立标注）',
    find: "  scope_type          TEXT NOT NULL DEFAULT 'global',",
    replace: "  -- 【实现自设】挂到非枚举列上（应判红）\n  scope_type          TEXT NOT NULL DEFAULT 'global',",
  },
  {
    id: 'META-08', kind: 'impl', file: 'schema',
    what: "重新给 memory_relations.relation 编造枚举 CHECK('contradicts','supports')（文档无出处、无标注）",
    find: '  relation       TEXT NOT NULL,',
    replace: "  relation       TEXT NOT NULL CHECK (relation IN ('contradicts','supports')),",
  },
  {
    id: 'META-12', kind: 'impl', file: 'pending',
    what: '把**本批已实现**的东西塞进待批台账（谎报欠债：半衰期 H/τ 换算）',
    find: '  // ══ 批 3：六路检索 ══',
    replace: "  {\n    id: 'P2-HALFLIFE',\n    item: '半衰期表 H 与 τ 换算（第 1 批已实现，谎报为待办）',\n    docRef: '§5.3',\n    batch: 2,\n    docAnchor: 'H/ln2',\n  },\n\n  // ══ 批 3：六路检索 ══",
  },
  {
    id: 'META-15', kind: 'impl', file: 'doc',
    what: '只改 §5.6.2 的权重 0.45·rel_norm → 0.50（§11 仍 .45）',
    find: '0.45·rel_norm', replace: '0.50·rel_norm',
  },
  {
    id: 'META-16', kind: 'impl', file: 'doc',
    what: '协同改：§11 absFloor=.05 与 values.ADMIT.absFloor 一起改成 .06（§5.6.2 仍是 0.05）',
    find: '`absFloor=.05`（**作用于 `rel_norm`', replace: '`absFloor=.06`（**作用于 `rel_norm`',
    also: [{
      file: 'values',
      find: 'export const ADMIT = { minRel: 0.30, absFloor: 0.05,',
      replace: 'export const ADMIT = { minRel: 0.30, absFloor: 0.06,',
    }],
  },
  {
    id: 'META-17', kind: 'impl', file: 'doc',
    what: '协同改：§11 rrfK=60 与 values.RECALL.rrfK 一起改成 61（§5.6.2 的 k=60 没动）',
    find: 'rrfK=60', replace: 'rrfK=61',
    also: [{
      file: 'values',
      find: 'fuzzyMaxChars: 160, rrfK: 60 }',
      replace: 'fuzzyMaxChars: 160, rrfK: 61 }',
    }],
  },
  {
    id: 'META-18', kind: 'impl', file: 'schema',
    what: "DDL 多一个枚举值：origin 加 'guessed'（文档无出处、无标注）",
    find: "CHECK (origin IN ('heard','said','inferred','imported','dreamed'))",
    replace: "CHECK (origin IN ('heard','said','inferred','imported','dreamed','guessed'))",
  },
  {
    id: 'META-19', kind: 'impl', file: 'schema',
    what: "DDL 少一个枚举值：origin 去掉 'dreamed'",
    find: "CHECK (origin IN ('heard','said','inferred','imported','dreamed'))",
    replace: "CHECK (origin IN ('heard','said','inferred','imported'))",
  },
  {
    id: 'META-20', kind: 'impl', file: 'schema',
    what: "DDL 多一个枚举值：outbox.status 加 'queued'（未登记的实现自设）",
    find: "CHECK (status IN ('pending','processing','done','dead'))",
    replace: "CHECK (status IN ('pending','processing','done','dead','queued'))",
  },
  {
    id: 'META-21', kind: 'impl', file: 'decay',
    what: 'dormant 在缺少 dormant_since 时直接跳到 archived（跳过"进入 dormant 后再 ≥90 天"）',
    find: "if (!Number.isFinite(sinceDormantMs)) return 'dormant'",
    replace: "if (!Number.isFinite(sinceDormantMs)) return ageDays >= dormantAfterDays + archiveAfterDays ? 'archived' : 'dormant'",
  },
  {
    id: 'META-22', kind: 'impl', file: 'amb',
    what: 'doc-ambiguities.md 删掉 A1（命名冲突记录被抹平）',
    find: '### A1. `moodFit` / `timeFit` 与 `mood_congruence` / `time_fit`\n',
    replace: '',
  },

  // ══════════════════════════════════════════════════════════
  // v4：专攻"这两轮新加的机制本身"
  //   docAnchor 体系 / id 集合 / batch 自洽 / 标注正反向 / 五枚举双向 / 边界整点
  // ══════════════════════════════════════════════════════════
  {
    id: 'META-30', kind: 'impl', file: 'schema',
    what: '去掉 outbox.status 的【实现自设】标注（保留登记行）：无出处取值失去声明',
    find: '  -- 【实现自设】文档 §9.2 只描述"退避→死信待人工"，未给出状态字符串；pending/processing/done/dead 为实现自设。\n',
    replace: '',
  },
  {
    id: 'META-34', kind: 'impl', file: 'schema',
    what: "epistemic_status 少一值：去掉 'retracted'",
    find: "CHECK (epistemic_status IN ('observed','confirmed','inferred','hypothesis','disputed','retracted')),",
    replace: "CHECK (epistemic_status IN ('observed','confirmed','inferred','hypothesis','disputed')),",
  },
  {
    id: 'META-35', kind: 'impl', file: 'schema',
    what: "status 少一值：去掉 'candidate'（§10.3 未回执停留态）",
    find: "CHECK (status IN ('candidate','active','dormant','superseded','archived','deleted')),",
    replace: "CHECK (status IN ('active','dormant','superseded','archived','deleted')),",
  },
  {
    id: 'META-36', kind: 'impl', file: 'schema',
    what: "memory_type 少一值：去掉 'identity'（不衰减类型）",
    find: "CHECK (memory_type IN ('episodic','semantic','social','procedural','affective','prospective','identity')),",
    replace: "CHECK (memory_type IN ('episodic','semantic','social','procedural','affective','prospective')),",
  },
  {
    id: 'META-37', kind: 'impl', file: 'schema',
    what: "sensitivity 少一值：去掉 'restricted'（最严一档）",
    find: "CHECK (sensitivity IN ('normal','personal','sensitive','restricted')),",
    replace: "CHECK (sensitivity IN ('normal','personal','sensitive')),",
  },
  {
    id: 'META-38', kind: 'impl', file: 'pending',
    what: '文档自相矛盾登记与文档实测不一致（§15.A:11≠12 → 11≠13）',
    find: '§15.A:11≠12', replace: '§15.A:11≠13',
  },
  {
    id: 'META-39', kind: 'impl', file: 'decay',
    what: 'active→dormant 整点被排除：ageDays >= 180 → > 180（第 180 天仍是 active）',
    find: "if (ageDays >= dormantAfterDays) return 'dormant'",
    replace: "if (ageDays > dormantAfterDays) return 'dormant'",
  },
  {
    id: 'META-40', kind: 'impl', file: 'decay',
    what: '180+90=270 整点被排除：ageDays >= 270 → > 270（第 270 天仍是 dormant）',
    find: "if (ageDays >= dormantAfterDays + archiveAfterDays) return 'archived'",
    replace: "if (ageDays > dormantAfterDays + archiveAfterDays) return 'archived'",
  },
  {
    id: 'META-41', kind: 'impl', file: 'decay',
    what: 'dormant→archived 的 90 天整点被排除（有 dormant_since 时第 90 天仍 dormant）',
    find: "return dormantDays >= archiveAfterDays ? 'archived' : 'dormant'",
    replace: "return dormantDays > archiveAfterDays ? 'archived' : 'dormant'",
  },
  {
    id: 'META-42', kind: 'impl', file: 'decay',
    what: 'H = ∞ 的 τ 不再是 Infinity（改成 MAX_SAFE_INTEGER）',
    find: 'return H === Infinity ? Infinity : H / Math.LN2',
    replace: 'return H === Infinity ? Number.MAX_SAFE_INTEGER : H / Math.LN2',
  },

  // ══════════════════════════════════════════════════════════
  // v5：专攻"四字段契约表 / 三类自设的边界 / 章节切片"
  // ══════════════════════════════════════════════════════════
  {
    id: 'V5-04', kind: 'impl', file: 'pending',
    what: '台账新增一条（字段齐全、锚也在文档里），但不进契约表',
    find: '  // ══ 批 3：六路检索 ══',
    replace: "  {\n    id: 'P2-NEW-ONE',\n    item: '未同步契约表的新条目',\n    docRef: '§5.1',\n    batch: 2,\n" +
      "    docAnchor: 'sal = .30·novelty + .25·affect + .20·goal + .15·self + .10·social',\n    anchorRef: '§5.1',\n  },\n\n" +
      '  // ══ 批 3：六路检索 ══',
  },
  {
    id: 'V5-09', kind: 'impl', file: 'schema',
    what: '标记降级：把枚举级【实现自设】写成【实现自设·约束】',
    find: '  -- 【实现自设】文档 §9.2 只描述"退避→死信待人工"，未给出状态字符串；pending/processing/done/dead 为实现自设。',
    replace: '  -- 【实现自设·约束】文档 §9.2 只描述"退避→死信待人工"，未给出状态字符串；pending/processing/done/dead 为实现自设。',
  },
  {
    id: 'V5-10', kind: 'impl', file: 'schema',
    what: '把【实现自设·约束】标注挂到未登记的列 scope_type 上',
    find: "  scope_type          TEXT NOT NULL DEFAULT 'global',",
    replace: "  -- 【实现自设·约束】挂到未登记列（应红）\n  scope_type          TEXT NOT NULL DEFAULT 'global',",
  },
  {
    id: 'V5-13', kind: 'impl', file: 'schema',
    what: '删掉 relation NOT NULL 的【实现自设·约束】标注（登记行还在）',
    find: '  -- 【实现自设·约束】文档未规定该列可空性；一条关系边没有类型即脏数据，故要求 NOT NULL。\n',
    replace: '',
  },

  // ══════════════════════════════════════════════════════════
  // v6：专攻 registry.js（结构化登记 = 新权威）
  //   登记内容 vs DDL 事实 / 登记自身 / 表级台账 / 跨类 / 自检函数是否真在干活
  // ══════════════════════════════════════════════════════════
  {
    id: 'R-01', kind: 'impl', file: 'schema',
    what: 'DDL 把 idx_mem_hash 改成 UNIQUE（registry 登记的是 unique:false）',
    find: 'CREATE INDEX IF NOT EXISTS idx_mem_hash ON memories(content_hash) WHERE content_hash IS NOT NULL;',
    replace: 'CREATE UNIQUE INDEX IF NOT EXISTS idx_mem_hash ON memories(content_hash) WHERE content_hash IS NOT NULL;',
  },
  {
    id: 'R-02', kind: 'impl', file: 'registry',
    what: 'registry INDEX_OWN 把 unique:false 改成 true（DDL 未动）',
    find: "    table: 'memories', columns: ['content_hash'], unique: false,",
    replace: "    table: 'memories', columns: ['content_hash'], unique: true,",
  },
  {
    id: 'R-03', kind: 'impl', file: 'schema',
    what: 'DDL 去掉 half_life_days > 0 的 CHECK（registry 登记 positive）',
    find: 'REAL CHECK (half_life_days IS NULL OR half_life_days > 0)',
    replace: 'REAL',
  },
  {
    id: 'R-04', kind: 'impl', file: 'registry',
    what: 'registry 把 max_length 512 改成 1024（DDL 仍是 512）',
    find: "    table: 'audit_logs', column: 'detail', kind: 'max_length', value: 512,",
    replace: "    table: 'audit_logs', column: 'detail', kind: 'max_length', value: 1024,",
  },
  {
    id: 'R-05', kind: 'impl', file: 'registry',
    what: "registry 把 relation 的约束类型从 not_null 改成 positive（DDL 仍 NOT NULL）",
    find: "    table: 'memory_relations', column: 'relation', kind: 'not_null',",
    replace: "    table: 'memory_relations', column: 'relation', kind: 'positive',",
  },
  {
    id: 'R-06', kind: 'impl', file: 'registry',
    what: "ENUM_OWN.docDefined 谎称 'running' 有文档出处（文档里 0 次出现）",
    find: "    docDefined: ['completed', 'partially_completed', 'failed', 'pending_backup_expiry'],",
    replace: "    docDefined: ['completed', 'partially_completed', 'failed', 'pending_backup_expiry', 'running'],",
  },
  {
    id: 'R-07', kind: 'impl', file: 'registry',
    what: 'docDefined 覆盖全部取值（把纯自设枚举说成"文档都有"）',
    find: "    values: ['pending', 'processing', 'done', 'dead'],\n    docDefined: null,",
    replace: "    values: ['pending', 'processing', 'done', 'dead'],\n    docDefined: ['pending', 'processing', 'done', 'dead'],",
  },
  {
    id: 'R-08', kind: 'impl', file: 'registry',
    what: '同一列同时登记为枚举自设与约束自设（persons.stage 进 CONSTRAINT_OWN）',
    find: 'export const CONSTRAINT_OWN = [\n',
    replace: "export const CONSTRAINT_OWN = [\n  {\n    table: 'persons', column: 'stage', kind: 'not_null',\n    docRef: '§6.5', docDefined: false,\n    reason: '串味测试：该列已在 ENUM_OWN',\n  },\n",
  },
  {
    id: 'R-09', kind: 'impl', file: 'registry',
    what: 'ENUM_OWN.values 与 DDL CHECK 不等（outbox.status 去掉 processing）',
    find: "    values: ['pending', 'processing', 'done', 'dead'],",
    replace: "    values: ['pending', 'done', 'dead'],",
  },
  {
    id: 'R-10', kind: 'impl', file: 'registry',
    what: 'ENUM_OWN 新增一条 DDL 里没有标注的枚举列（memories.status）',
    find: "  {\n    table: 'outbox', column: 'status',",
    replace: "  {\n    table: 'memories', column: 'status',\n    values: ['candidate', 'active', 'dormant', 'superseded', 'archived', 'deleted'],\n    docDefined: null,\n    docRef: '§4.5',\n    reason: '误登记：该列取值全部有文档出处',\n  },\n  {\n    table: 'outbox', column: 'status',",
  },
  {
    id: 'R-12', kind: 'impl', file: 'registry',
    what: "TABLE_LEDGER 删掉 outbox 一行（表集合少一张）",
    find: "  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },\n",
    replace: '',
  },
  {
    id: 'R-13', kind: 'impl', file: 'registry',
    what: '某表 mvp 由 false 改 true（approval_requests，★ 数变 30）',
    find: "  { name: 'approval_requests', logical: true, mvp: false, docRef: '§4.3' },",
    replace: "  { name: 'approval_requests', logical: true, mvp: true, docRef: '§4.3' },",
  },
  {
    id: 'R-15', kind: 'impl', file: 'schema',
    what: 'DDL 多建一张表（zzz_extra，台账里没有）',
    find: 'CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox(status, next_attempt_at);',
    replace: 'CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox(status, next_attempt_at);\nCREATE TABLE IF NOT EXISTS zzz_extra (id TEXT PRIMARY KEY);',
  },
  {
    id: 'R-16', kind: 'impl', file: 'registry',
    what: '文档与台账**同时**删掉 `decisions`（考"数量下限 45/43"是否真的兜得住）',
    find: "  { name: 'decisions', logical: true, mvp: true, docRef: '§4.3' },\n",
    replace: '',
    also: [{
      file: 'doc',
      find: '`plan_steps` / `decisions`★ |',
      replace: '`plan_steps` |',
    }],
  },
  {
    id: 'R-17', kind: 'impl', file: 'registry',
    what: '把索引列塞进 ENUM_OWN（content_hash 当枚举自设登记）',
    find: "  {\n    table: 'outbox', column: 'status',",
    replace: "  {\n    table: 'memories', column: 'content_hash',\n    values: ['h1', 'h2'],\n    docDefined: null,\n    docRef: '§5.2',\n    reason: '跨类串味：它只是索引选择',\n  },\n  {\n    table: 'outbox', column: 'status',",
  },
  {
    id: 'R-18', kind: 'impl', file: 'schema',
    what: '给索引列加【实现自设】标注（索引类不该有标注）',
    find: 'CREATE INDEX IF NOT EXISTS idx_mem_hash ON memories(content_hash) WHERE content_hash IS NOT NULL;',
    replace: '-- 【实现自设】索引选择被误标成枚举自设\nCREATE INDEX IF NOT EXISTS idx_mem_hash ON memories(content_hash) WHERE content_hash IS NOT NULL;',
  },
  {
    id: 'R-20', kind: 'impl', file: 'registry',
    what: "COLUMN_EXTRA_OWN 删掉 total_budget（§7.4 额外列少一条）",
    find: "  { table: 'context_snapshots', column: 'total_budget', docRef: '§7.4', reason: '本次生效的总预算（与 token_budget 区分：后者是实际用量）' },\n",
    replace: '',
  },
  {
    id: 'R-21', kind: 'impl', file: 'registry',
    what: "COLUMN_EXTRA_OWN 加一条 DDL 里不存在的列（summary）",
    find: "  { table: 'context_snapshots', column: 'total_budget', docRef: '§7.4', reason: '本次生效的总预算（与 token_budget 区分：后者是实际用量）' },",
    replace: "  { table: 'context_snapshots', column: 'total_budget', docRef: '§7.4', reason: '本次生效的总预算（与 token_budget 区分：后者是实际用量）' },\n  { table: 'context_snapshots', column: 'summary', docRef: '§7.4', reason: '幽灵列' },",
  },
  {
    id: 'R-23', kind: 'impl', file: 'registry',
    what: "docDefined 含一个不在 values 里的取值（'deleted'，文档里确实出现）——只有 registryProblems 管这条",
    find: "    docDefined: ['completed', 'partially_completed', 'failed', 'pending_backup_expiry'],",
    replace: "    docDefined: ['completed', 'partially_completed', 'failed', 'pending_backup_expiry', 'deleted'],",
  },

  // ══════════════════════════════════════════════════════════
  // v7：专攻 registryProblems 的可注入签名 + 台账一致性
  //   目标：找出"只靠 registryProblems 一条命"的违规类别
  // ══════════════════════════════════════════════════════════
  {
    id: 'V7-01', kind: 'impl', file: 'registry',
    what: '恢复默认参数：tableProblems(T = TABLE_LEDGER, X = EXTRA_TABLES)（无参不再抛错）',
    find: 'export function tableProblems(T, X) {',
    replace: 'export function tableProblems(T = TABLE_LEDGER, X = EXTRA_TABLES) {',
  },
  {
    id: 'V7-02', kind: 'impl', file: 'registry',
    what: '恢复默认参数：enumProblems(E = ENUM_OWN)（无参不再抛错）',
    find: 'export function enumProblems(E) {',
    replace: 'export function enumProblems(E = ENUM_OWN) {',
  },
  {
    id: 'V7-03', kind: 'impl', file: 'registry',
    what: '五个单类函数全部恢复默认参数（无参调用一律不再抛错）',
    find: 'export function enumProblems(E) {',
    replace: 'export function enumProblems(E = ENUM_OWN) {',
    also: [
      { file: 'registry', find: 'export function constraintProblems(C) {', replace: 'export function constraintProblems(C = CONSTRAINT_OWN) {' },
      { file: 'registry', find: 'export function indexProblems(I) {', replace: 'export function indexProblems(I = INDEX_OWN) {' },
      { file: 'registry', find: 'export function columnExtraProblems(K) {', replace: 'export function columnExtraProblems(K = COLUMN_EXTRA_OWN) {' },
      { file: 'registry', find: 'export function tableProblems(T, X) {', replace: 'export function tableProblems(T = TABLE_LEDGER, X = EXTRA_TABLES) {' },
    ],
  },
  {
    id: 'V7-04', kind: 'impl', file: 'registry',
    what: 'enumProblems 忽略入参（函数体里 E = ENUM_OWN）：注入脏枚举应当变红',
    find: '  const problems = []\n  for (const e of E) {',
    replace: '  E = ENUM_OWN\n  const problems = []\n  for (const e of E) {',
  },
  {
    id: 'V7-05', kind: 'impl', file: 'registry',
    what: 'tableProblems 忽略入参（函数体里 T = TABLE_LEDGER）：注入 5 行台账应当变红',
    find: '  const problems = []\n  const names = T.map',
    replace: '  T = TABLE_LEDGER\n  const problems = []\n  const names = T.map',
  },
  {
    id: 'V7-06', kind: 'impl', file: 'registry',
    what: '删掉"docDefined 全覆盖 → 不该登记为自设"这条分支',
    find: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n',
    replace: '',
  },
  {
    id: 'V7-07', kind: 'impl', file: 'registry',
    what: '删掉"docDefined 含不在 values 里的取值"这条分支',
    find: "      if (bad.length) problems.push(`enum ${e.table}.${e.column} 的 docDefined 含不在 values 里的取值：${bad.join(',')}`)\n",
    replace: '',
  },
  {
    id: 'V7-08', kind: 'impl', file: 'registry',
    what: "枚举登记的必填字段里去掉 'reason'（缺理由不再报）",
    find: "    for (const f of ['table', 'column', 'values', 'docRef', 'reason']) {",
    replace: "    for (const f of ['table', 'column', 'values', 'docRef']) {",
  },
  {
    id: 'V7-09', kind: 'impl', file: 'registry',
    what: 'TABLE_LEDGER 里把文档外行 outbox 再复制一行（文档外表数与 EXTRA_TABLES 不再一致）',
    find: "  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },",
    replace: "  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },\n" +
      "  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },",
  },
  {
    id: 'V7-10', kind: 'impl', file: 'registry',
    what: '组合：复制 outbox 行 + 关掉 tableProblems 缺省（这条违规还有别的断言抓吗）',
    find: "  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },",
    replace: "  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },\n" +
      "  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },",
    also: [{ file: 'registry', find: '  const problems = []\n  const names = T.map', replace: '  T = TABLE_LEDGER\n  const problems = []\n  const names = T.map' }],
  },
  {
    id: 'V7-11', kind: 'impl', file: 'registry',
    what: 'COLUMN_EXTRA_OWN 某行删掉 docRef（缺字段）',
    find: "  { table: 'context_snapshots', column: 'total_budget', docRef: '§7.4', reason: '本次生效的总预算（与 token_budget 区分：后者是实际用量）' },",
    replace: "  { table: 'context_snapshots', column: 'total_budget', reason: '本次生效的总预算（与 token_budget 区分：后者是实际用量）' },",
  },
  {
    id: 'V7-12', kind: 'impl', file: 'registry',
    what: '组合：COLUMN_EXTRA_OWN 缺 docRef + 关掉 columnExtraProblems 缺省',
    find: "  { table: 'context_snapshots', column: 'total_budget', docRef: '§7.4', reason: '本次生效的总预算（与 token_budget 区分：后者是实际用量）' },",
    replace: "  { table: 'context_snapshots', column: 'total_budget', reason: '本次生效的总预算（与 token_budget 区分：后者是实际用量）' },",
    also: [{ file: 'registry', find: '  const problems = []\n  for (const c of K) {', replace: '  K = COLUMN_EXTRA_OWN\n  const problems = []\n  for (const c of K) {' }],
  },
  {
    id: 'V7-13', kind: 'impl', file: 'registry',
    what: '组合：docDefined 全覆盖 + 关掉 enumProblems 缺省（这条违规还有别的断言抓吗）',
    find: '  const problems = []\n  for (const e of E) {', replace: '  E = ENUM_OWN\n  const problems = []\n  for (const e of E) {',
    also: [{
      file: 'registry',
      find: "    values: ['pending', 'processing', 'done', 'dead'],\n    docDefined: null,",
      replace: "    values: ['pending', 'processing', 'done', 'dead'],\n    docDefined: ['pending', 'processing', 'done', 'dead'],",
    }],
  },
  {
    id: 'V7-14', kind: 'impl', file: 'registry',
    what: '组合：docDefined 含 values 外的取值 + 关掉 enumProblems 缺省',
    find: '  const problems = []\n  for (const e of E) {', replace: '  E = ENUM_OWN\n  const problems = []\n  for (const e of E) {',
    also: [{
      file: 'registry',
      find: "    docDefined: ['completed', 'partially_completed', 'failed', 'pending_backup_expiry'],",
      replace: "    docDefined: ['completed', 'partially_completed', 'failed', 'pending_backup_expiry', 'deleted'],",
    }],
  },
  {
    id: 'V7-15', kind: 'impl', file: 'registry',
    what: '组合：枚举缺 reason + 关掉 enumProblems 缺省',
    find: '  const problems = []\n  for (const e of E) {', replace: '  E = ENUM_OWN\n  const problems = []\n  for (const e of E) {',
    also: [{
      file: 'registry',
      find: "    docRef: '§10.2',\n    reason: '文档描述审批票生命周期但未枚举状态字符串',",
      replace: "    docRef: '§10.2',",
    }],
  },
  {
    id: 'V7-16', kind: 'impl', file: 'registry',
    what: '忽略注入参数（整体）：函数内部把 override 置空，自测注入两条都应失效',
    find: 'export function registryProblems(override = null) {\n',
    replace: 'export function registryProblems(override = null) {\n  override = null\n',
  },
  {
    id: 'V7-17', kind: 'impl', file: 'registry',
    what: 'TABLE_LEDGER 把文档外行 outbox 标成 logical:true（表级口径错）',
    find: "  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },",
    replace: "  { name: 'outbox', logical: true, mvp: false, docRef: '§4.3' },",
  },

  // ══════════════════════════════════════════════════════════
  // v8：攻 5 个单类函数 + 汇总 + A 级注入自测的强度
  // ══════════════════════════════════════════════════════════
  {
    id: 'V8-01', kind: 'impl', file: 'registry',
    what: '恢复默认参数：constraintProblems(C = CONSTRAINT_OWN)',
    find: 'export function constraintProblems(C) {',
    replace: 'export function constraintProblems(C = CONSTRAINT_OWN) {',
  },
  {
    id: 'V8-02', kind: 'impl', file: 'registry',
    what: '恢复默认参数：indexProblems(I = INDEX_OWN)',
    find: 'export function indexProblems(I) {',
    replace: 'export function indexProblems(I = INDEX_OWN) {',
  },
  {
    id: 'V8-03', kind: 'impl', file: 'registry',
    what: '恢复默认参数：columnExtraProblems(K = COLUMN_EXTRA_OWN)',
    find: 'export function columnExtraProblems(K) {',
    replace: 'export function columnExtraProblems(K = COLUMN_EXTRA_OWN) {',
  },
  {
    id: 'V8-04', kind: 'impl', file: 'registry',
    what: 'registryProblems 汇总时漏掉 indexProblems（少检查一类）',
    find: '    ...indexProblems(I),\n',
    replace: '',
  },
  {
    id: 'V8-05', kind: 'impl', file: 'registry',
    what: 'registryProblems 汇总时漏掉 tableProblems（少检查一类）',
    find: '    ...tableProblems(T, X),\n',
    replace: '',
  },
  {
    id: 'V8-06', kind: 'impl', file: 'registry',
    what: 'registryProblems 汇总时漏掉 columnExtraProblems（少检查一类）',
    find: '    ...columnExtraProblems(K),\n',
    replace: '',
  },
  {
    id: 'V8-07', kind: 'impl', file: 'registry',
    what: "汇总层：enums 未注入时取空数组（pick('enums') 的严格版本退化成 key==='enums' ? [] : S[key]）",
    find: "  const E = pick('enums')",
    replace: "  const E = Object.hasOwn(o, 'enums') ? o.enums : []",
  },
  {
    id: 'V8-08', kind: 'impl', file: 'registry',
    what: '白名单式假实现：indexProblems 对真实登记返回 []，对其它入参返回含探针名的固定串',
    find: '  const problems = []\n  for (const i of I) {',
    replace: "  if (I === INDEX_OWN) return []\n  return ['index zzz_probe_idx 缺 unique / docRef']\n  const problems = []\n  for (const i of I) {",
  },
  {
    id: 'V8-09', kind: 'impl', file: 'registry',
    what: '白名单式假实现（indexProblems）+ INDEX_OWN 缺 reason（这条违规还有独立断言吗）',
    find: '  const problems = []\n  for (const i of I) {',
    replace: "  if (I === INDEX_OWN) return []\n  return ['index zzz_probe_idx 缺 unique / docRef']\n  const problems = []\n  for (const i of I) {",
    also: [{
      file: 'registry',
      find: "    reason: '文档要求\"同 content_hash → 合并\"；UNIQUE 会让第二条插入失败，把合并变成报错',\n",
      replace: '',
    }],
  },
  {
    id: 'V8-10', kind: 'impl', file: 'registry',
    what: '白名单式假实现：tableProblems 对真实台账返回 []，对其它入参返回含 43/重复 的固定串',
    find: '  const problems = []\n  const names = T.map',
    replace: "  if (T === TABLE_LEDGER) return []\n  return ['zzz_probe_44 TABLE_LEDGER 逻辑表应为 43，实际 5；TABLE_LEDGER 重复：x']\n  const problems = []\n  const names = T.map",
  },
  {
    id: 'V8-11', kind: 'impl', file: 'registry',
    what: 'tableProblems 的 43 从"必须等于"放宽成"不得少于"（多一张表不再报）',
    find: '  if (logical.length !== 43) problems.push',
    replace: '  if (logical.length < 43) problems.push',
  },
  {
    id: 'V8-12', kind: 'impl', file: 'registry',
    what: 'tableProblems 的 29（★ 数）从"必须等于"放宽成"不得少于"',
    find: '  if (mvp.length !== 29) problems.push',
    replace: '  if (mvp.length < 29) problems.push',
  },
  {
    id: 'V8-13', kind: 'impl', file: 'registry',
    what: '对照：enumProblems 恒返回固定串（真实登记也会非空，应被汇总断言抓住）',
    find: '  const problems = []\n  for (const e of E) {',
    replace: "  return ['enum x 缺 reason docDefined 不该登记为自设']\n  const problems = []\n  for (const e of E) {",
  },
  {
    id: 'V8-14', kind: 'impl', file: 'registry',
    what: '对照：indexProblems 忽略入参（注入的 unique 非布尔应当报出）',
    find: '  const problems = []\n  for (const i of I) {',
    replace: '  I = INDEX_OWN\n  const problems = []\n  for (const i of I) {',
  },

  // ══════════════════════════════════════════════════════════
  // v9：攻"无参抛错 / 组合不变式 / 反空转 / 探针名 / 等号两侧"
  // ══════════════════════════════════════════════════════════
  {
    id: 'V9-01', kind: 'impl', file: 'registry',
    what: '条件漏类：只在"传了 5 个键"时漏掉 indexProblems（单类脏仍能报出）',
    find: '    ...indexProblems(I),\n',
    replace: "    ...(Object.keys(o).length >= 5 ? [] : indexProblems(I)),\n",
  },
  {
    id: 'V9-02', kind: 'impl', file: 'registry',
    what: '无参抛错的错误串改成英文（不再含"必须显式传入数组"）',
    find: "  if (!Array.isArray(E)) throw new Error('enumProblems 必须显式传入数组（不提供默认参数，避免\"缺省被改成空数组\"这类静默空转）')\n",
    replace: "  if (!Array.isArray(E)) throw new Error('enumProblems: array required')\n",
  },
  {
    id: 'V9-03', kind: 'impl', file: 'registry',
    what: '删掉 enumProblems 的入参类型检查（无参时变成 TypeError）',
    find: "  if (!Array.isArray(E)) throw new Error('enumProblems 必须显式传入数组（不提供默认参数，避免\"缺省被改成空数组\"这类静默空转）')\n",
    replace: '',
  },
  {
    id: 'V9-04', kind: 'impl', file: 'registry',
    what: '假实现：enumProblems 过滤掉所有"真实登记表名"的问题串（探针名仍能报出）',
    find: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n  }\n  return problems\n}',
    replace: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n  }\n  return problems.filter((s) => !/outbox|traits|persons|deletion_jobs|approval_requests/.test(s))\n}',
  },
  {
    id: 'V9-05', kind: 'impl', file: 'registry',
    what: '假实现：enumProblems 只过滤 outbox 的问题串（最隐蔽的一种）',
    find: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n  }\n  return problems\n}',
    replace: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n  }\n  return problems.filter((s) => !/outbox/.test(s))\n}',
  },
  {
    id: 'V9-06', kind: 'impl', file: 'registry',
    what: 'tableProblems 的 43 从"必须等于"改成"多于才报"（> 43）',
    find: '  if (logical.length !== 43) problems.push',
    replace: '  if (logical.length > 43) problems.push',
  },
  {
    id: 'V9-07', kind: 'impl', file: 'registry',
    what: 'tableProblems 的 29 从"必须等于"改成"多于才报"（> 29）',
    find: '  if (mvp.length !== 29) problems.push',
    replace: '  if (mvp.length > 29) problems.push',
  },
  {
    id: 'V9-08', kind: 'impl', file: 'registry',
    what: '汇总去掉串味检测（同一列同时进枚举与约束不再报）',
    find: '  for (const c of C) {\n    if (enumCols.has(`${c.table}.${c.column}`)) problems.push(`${c.table}.${c.column} 同时被登记为枚举自设与约束自设`)\n  }\n',
    replace: '',
  },
  {
    id: 'V9-09', kind: 'impl', file: 'registry',
    what: 'registrySnapshot 的 tables 被裁剪成 5 条（快照不再等于真实台账）',
    find: '    tables: TABLE_LEDGER,',
    replace: '    tables: TABLE_LEDGER.slice(0, 5),',
  },

  // ══════════════════════════════════════════════════════════
  // v10：攻"两类注入数据缺一不可 / push-pop 卫生 / 值错误 vs 缺字段 / 等号写法"
  // ══════════════════════════════════════════════════════════
  {
    id: 'V10-01', kind: 'impl', file: 'registry',
    what: '假实现（只报真实表名）：探针行的问题一律被过滤掉',
    find: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n  }\n  return problems\n}',
    replace: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n  }\n  return problems.filter((s) => /outbox|traits|persons|deletion_jobs|approval_requests/.test(s))\n}',
  },
  {
    id: 'V10-02', kind: 'impl', file: 'registry',
    what: '假实现（只报探针行）：真实登记表名的问题一律被过滤掉',
    find: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n  }\n  return problems\n}',
    replace: '      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n  }\n  return problems.filter((s) => /zzz_probe/.test(s))\n}',
  },
  {
    id: 'V10-03', kind: 'impl', file: 'registry',
    what: '等价于"push 后未 pop"：真实登记里永久留一条缺 reason 的脏行',
    find: 'export const ENUM_OWN = [\n',
    replace: "export const ENUM_OWN = [\n  { table: 'outbox', column: 'status_probe', values: ['a'], docDefined: null, docRef: '§9.2' },\n",
  },
  {
    id: 'V10-04', kind: 'impl', file: 'registry',
    what: '43 的判断换成等价写法 Math.abs(x-43) > 0（语义与 !== 相同）',
    find: '  if (logical.length !== 43) problems.push',
    replace: '  if (Math.abs(logical.length - 43) > 0) problems.push',
  },
  {
    id: 'V10-05', kind: 'impl', file: 'registry',
    what: '29 的判断换成等价写法 x < 29 || x > 29（语义与 !== 相同）',
    find: '  if (mvp.length !== 29) problems.push',
    replace: '  if (mvp.length < 29 || mvp.length > 29) problems.push',
  },
  {
    id: 'V10-06', kind: 'impl', file: 'registry',
    what: "真实登记里把 outbox.status 的 reason 换成 'x'（非空但语义全丢）",
    find: '    reason: \'文档只说"退避→死信待人工"，未给状态名\',',
    replace: "    reason: 'x',",
  },
  {
    id: 'V10-07', kind: 'impl', file: 'registry',
    what: '真实登记里把 outbox.status 的 reason 删掉（真实行缺字段）',
    find: '    reason: \'文档只说"退避→死信待人工"，未给状态名\',\n',
    replace: '',
  },
  {
    id: 'V10-08', kind: 'impl', file: 'registry',
    what: 'enumProblems 不再检查 docDefined（只留必填字段与 values 非空）',
    find: '    if (e.docDefined) {\n      const bad = e.docDefined.filter((v) => !e.values.includes(v))\n      if (bad.length) problems.push(`enum ${e.table}.${e.column} 的 docDefined 含不在 values 里的取值：${bad.join(\',\')}`)\n      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)\n    }\n',
    replace: '',
  },

  // ══════════════════════════════════════════════════════════
  // 批 2（v11）：强度/生命周期/事件/召回准入/模糊通道
  // ══════════════════════════════════════════════════════════
  {
    id: 'B2-R01', batch: 2, kind: 'impl', file: 'recall',
    what: 'fuse：缺通道时只剔分子不剔分母（分母用全部 enabled 通道）',
    find: 'const wm = wMax(used, weights, k)',
    replace: 'const wm = wMax(enabled, weights, k)',
  },
  {
    id: 'B2-R02', batch: 2, kind: 'impl', file: 'recall',
    what: 'fuse：分母 k+rank 多加 1（等价于 k 从 60 变 61）',
    find: '0) / (k + Number(ranks[c]))',
    replace: '0) / (k + 1 + Number(ranks[c]))',
  },
  {
    id: 'B2-R03', batch: 2, kind: 'impl', file: 'recall',
    what: 'hasValidHit：null 分数被 ?? 兜底成有效（0 是有限数值）',
    find: "      score = Object.hasOwn(value, 'score') ? value.score\n        : (Object.hasOwn(value, 'rank') ? value.rank : value.value)",
    replace: '      score = value.score ?? value.rank ?? value.value ?? 0',
  },
  {
    id: 'B2-R04', batch: 2, kind: 'impl', file: 'recall',
    what: 'admit：门槛 >= 改成 >（边界值不再准入）',
    find: 'return p.hasValidHit === true && relNorm >= Math.max(minRel * top1, absFloor)',
    replace: 'return p.hasValidHit === true && relNorm > Math.max(minRel * top1, absFloor)',
  },
  {
    id: 'B2-R05', batch: 2, kind: 'impl', file: 'recall',
    what: 'admit：max(minRel*top1, absFloor) 改成 min(...)',
    find: 'return p.hasValidHit === true && relNorm >= Math.max(minRel * top1, absFloor)',
    replace: 'return p.hasValidHit === true && relNorm >= Math.min(minRel * top1, absFloor)',
  },
  {
    id: 'B2-R06', batch: 2, kind: 'impl', file: 'recall',
    what: 'rank：final 从乘子连乘改成加法',
    find: 'let final = c.base * c.interference * diversity',
    replace: 'let final = c.base + c.interference * diversity',
  },
  {
    id: 'B2-R07', batch: 2, kind: 'impl', file: 'recall',
    what: 'rank：删掉 finalMin 判断（只受 topK 限制）',
    find: '    const passes = x.final >= finalMin && injectedCount < topK',
    replace: '    const passes = injectedCount < topK',
  },
  {
    id: 'B2-R08', batch: 2, kind: 'impl', file: 'recall',
    what: 'rank：topK 失效（满足 finalMin 的全部注入）',
    find: '    const passes = x.final >= finalMin && injectedCount < topK',
    replace: '    const passes = x.final >= finalMin',
  },
  {
    id: 'B2-R09', batch: 2, kind: 'impl', file: 'recall',
    what: 'rank：前瞻加成 +0.10 改成 ×1.1',
    find: 'if (intentionHit) final = Math.min(1, final + 0.10)',
    replace: 'if (intentionHit) final = Math.min(1, final * 1.1)',
  },
  {
    id: 'B2-R10', batch: 2, kind: 'impl', file: 'recall',
    what: 'tierOf：normal 阈值 0.15 的 >= 改成 >',
    find: 'if (v >= Number(d.normalThreshold)) return TIER.NORMAL',
    replace: 'if (v > Number(d.normalThreshold)) return TIER.NORMAL',
  },
  {
    id: 'B2-R11', batch: 2, kind: 'impl', file: 'recall',
    what: 'tierOf：fuzzy 阈值 0.10 的 >= 改成 >',
    find: 'if (v >= Number(d.fuzzyThreshold)) return TIER.REDUCED',
    replace: 'if (v > Number(d.fuzzyThreshold)) return TIER.REDUCED',
  },
  {
    id: 'B2-R12', batch: 2, kind: 'impl', file: 'recall',
    what: 'interference：同 fact_key 全部保留（不再 ×0.2）',
    find: 'sorted.slice(1).forEach((c) => { out[c.id] = (out[c.id] ?? 1) * 0.2 })',
    replace: 'sorted.slice(1).forEach(() => {})',
  },
  {
    id: 'B2-R13', batch: 2, kind: 'impl', file: 'recall',
    what: 'interference：同实体阈值 3 → 4',
    find: 'if (group.length <= 3) continue',
    replace: 'if (group.length <= 4) continue',
  },
  {
    id: 'B2-R14', batch: 2, kind: 'impl', file: 'recall',
    what: 'interference：×0.8 不累计（每条只乘一次）',
    find: 'out[c.id] = (out[c.id] ?? 1) * Math.pow(0.8, i + 1)',
    replace: 'out[c.id] = (out[c.id] ?? 1) * 0.8',
  },
  {
    id: 'B2-R15', batch: 2, kind: 'impl', file: 'recall',
    what: 'formatFuzzyBlock：gist 截断 40 → 60 字',
    find: 'const gistMax = 40',
    replace: 'const gistMax = 60',
  },
  {
    id: 'B2-E01', batch: 2, kind: 'impl', file: 'events',
    what: 'stateAt：无 created 事件时用当前 status 冒充历史（Q7 的近似标记被抹掉）',
    find: "      status: null, historyIncomplete: true, incomplete: true, exists: true,\n      approximate: true, reason: 'no_event_log',",
    replace: "      status: memory.status ?? 'active', historyIncomplete: false, incomplete: false, exists: true,\n      approximate: false, reason: null,",
  },
  {
    id: 'B2-E01b', batch: 2, kind: 'impl', file: 'events',
    what: 'stateAt：无事件史时 approximate 标成 false（近似不可见）',
    find: "      approximate: true, reason: 'no_event_log',",
    replace: "      approximate: false, reason: 'no_event_log',",
  },
  {
    id: 'B2-E02', batch: 2, kind: 'impl', file: 'events',
    what: 'eventsUpTo：≤T 改成 <T（同刻事件被排除）',
    find: 'new Date(e.at ?? e.event_time ?? e.eventTime).getTime() <= limit',
    replace: 'new Date(e.at ?? e.event_time ?? e.eventTime).getTime() < limit',
  },
  {
    id: 'B2-E03', batch: 2, kind: 'impl', file: 'events',
    what: 'eventsUpTo：同一时刻不再按 seq 定序',
    find: 'return Number(a.seq ?? 0) - Number(b.seq ?? 0)',
    replace: 'return 0',
  },
  {
    id: 'B2-E04', batch: 2, kind: 'impl', file: 'events',
    what: 'restore：单次上限 3 → 4',
    find: 'if (list.length > maxItems) {',
    replace: 'if (list.length > maxItems + 1) {',
  },
  {
    id: 'B2-E05', batch: 2, kind: 'impl', file: 'events',
    what: 'restore：允许非 archived 的记录被"恢复"',
    find: "if (row.status !== 'archived') {",
    replace: 'if (false) {',
  },
  {
    id: 'B2-E07', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle：归档计龄用 created_at 而不是 dormant_since',
    find: 'if ((nowMs - new Date(row.dormant_since).getTime()) / DAY >= archiveAfterDays) {',
    replace: 'if ((nowMs - new Date(row.created_at).getTime()) / DAY >= archiveAfterDays) {',
  },
  {
    id: 'B2-E08', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle：90 天的 >= 改成 >（第 90 天不归档）',
    find: '>= archiveAfterDays',
    replace: '> archiveAfterDays',
  },
  {
    id: 'B2-E09', batch: 2, kind: 'impl', file: 'events',
    what: 'recordAccess：把 admin_view 也算成"更新用户访问"',
    find: "const updates = actor === 'user' && USER_ACCESS_SOURCES.has(source)",
    replace: "const updates = actor === 'user' && (USER_ACCESS_SOURCES.has(source) || source === 'admin_view')",
  },
  {
    id: 'B2-M01', batch: 2, kind: 'impl', file: 'memory',
    what: 'dedupeOrMerge：同 content_hash 不再合并（插入第二条）',
    find: 'const sameHash = ex && (ex.content_hash === hash)',
    replace: 'const sameHash = false',
  },
  {
    id: 'B2-M02', batch: 2, kind: 'impl', file: 'memory',
    what: 'dedupeOrMerge：合并时 access_count 不求和（只留旧值）',
    find: 'access_count: Number(ex.access_count ?? 0) + Number(candidate.access_count ?? candidate.accessCount ?? 0),',
    replace: 'access_count: Number(ex.access_count ?? 0),',
  },
  {
    id: 'B2-M03', batch: 2, kind: 'impl', file: 'memory',
    what: 'dedupeOrMerge：取代新条不写 supersedes_memory_id',
    find: 'supersedes_memory_id: ex.id,',
    replace: 'supersedes_memory_id: null,',
  },
  {
    id: 'B2-T01', batch: 2, kind: 'impl', file: 'retention',
    what: 'retentionFactor：不 clamp（可返回 >1 / <0）',
    find: 'return clamp01(Number(strength) / divisor)',
    replace: 'return Number(strength) / divisor',
  },
  {
    id: 'B2-T02', batch: 2, kind: 'impl', file: 'retention',
    what: 'NORMALIZE_BY_TYPE：episodic 的归一化系数 1 → 2',
    find: 'episodic: 1, affective: 1,',
    replace: 'episodic: 2, affective: 1,',
  },
  {
    id: 'B2-P01', batch: 2, kind: 'impl', file: 'epistemic',
    what: 'approveEpistemic：不带证据也放行',
    find: 'if (!ev.length) {',
    replace: 'if (false) {',
  },
  {
    id: 'B2-P02', batch: 2, kind: 'impl', file: 'epistemic',
    what: 'approveEpistemic：顺手改写 origin（两轴被搅在一起）',
    find: 'db.prepare("UPDATE memories SET epistemic_status = \'confirmed\', last_verified_at = ? WHERE id = ?")',
    replace: 'db.prepare("UPDATE memories SET epistemic_status = \'confirmed\', origin = \'said\', last_verified_at = ? WHERE id = ?")',
  },
  {
    id: 'B2-C01', batch: 2, kind: 'impl', file: 'consolidation',
    what: 'canReconsolidate：confidence > 0.7 改成 >= 0.7',
    find: 'if (!(confidence > 0.7))',
    replace: 'if (!(confidence >= 0.7))',
  },
  {
    id: 'B2-C02', batch: 2, kind: 'impl', file: 'consolidation',
    what: 'canReconsolidate：窗口 6 小时 → 12 小时',
    find: 'nowMs - lastMs < 6 * 3600 * 1000',
    replace: 'nowMs - lastMs < 12 * 3600 * 1000',
  },
  {
    id: 'B2-C03', batch: 2, kind: 'impl', file: 'consolidation',
    what: 'canReconsolidate：≥3 次改成 >3 次（第 3 次被放行）',
    find: 'if (count >= 3) reasons.push',
    replace: 'if (count > 3) reasons.push',
  },
  {
    id: 'B2-C04', batch: 2, kind: 'impl', file: 'consolidation',
    what: 'canReconsolidate：允许改写 quote',
    find: "  if (p.wouldRewriteQuote === true) reasons.push('quote 永不改写')\n",
    replace: '',
  },

  // ══════════════════════════════════════════════════════════
  // v12：攻"新判据形式"——正向基线 / 方向 vs 边界 / 纯函数 vs 作业 / 库 vs 返回值
  // ══════════════════════════════════════════════════════════
  {
    id: 'B3-C05', batch: 2, kind: 'impl', file: 'consolidation',
    what: 'canReconsolidate 方向反转：6h 窗口内禁止、窗口外放行',
    find: "  if (lastMs !== null && nowMs - lastMs < 6 * 3600 * 1000) {\n    // 6 小时窗口内是**允许**的，只是计数受限；窗口外反而不能算\"再巩固\"\n  } else if (lastMs !== null) {\n    reasons.push('超出 6 小时再巩固窗口')\n  }\n",
    replace: "  if (lastMs !== null && nowMs - lastMs < 6 * 3600 * 1000) {\n    reasons.push('窗口内不允许再巩固（方向反转）')\n  }\n",
  },
  {
    id: 'B3-C06', batch: 2, kind: 'impl', file: 'consolidation',
    what: 'canReconsolidate 恒拒：无论输入一律 allowed=false',
    find: 'return { allowed: reasons.length === 0, reasons }',
    replace: 'return { allowed: false, reasons }',
  },
  {
    id: 'B3-C07', batch: 2, kind: 'impl', file: 'consolidation',
    what: 'canReconsolidate 恒放：无论输入一律 allowed=true',
    find: 'return { allowed: reasons.length === 0, reasons }',
    replace: 'return { allowed: true, reasons }',
  },
  {
    id: 'B3-E10', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle 锚点漏 last_user_accessed_at（退回 v11 的 bug）',
    find: '      new Date(row.last_user_accessed_at ?? 0).getTime(),\n',
    replace: '',
  },
  {
    id: 'B3-E11', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle 锚点漏 last_reinforced_at',
    find: '      new Date(row.last_reinforced_at ?? 0).getTime(),\n',
    replace: '',
  },
  {
    id: 'B3-E12', batch: 2, kind: 'impl', file: 'events',
    what: 'recordAccess 返回 updatesUserAccess=true 但不写库（返回层 vs 库层）',
    find: '  if (updates) {\n    db.prepare(\'UPDATE memories SET last_user_accessed_at = ? WHERE id = ?\').run(at, String(p.memoryId ?? p.memory_id))\n  }',
    replace: '  if (false) {\n    db.prepare(\'UPDATE memories SET last_user_accessed_at = ? WHERE id = ?\').run(at, String(p.memoryId ?? p.memory_id))\n  }',
  },
  {
    id: 'B3-E13', batch: 2, kind: 'impl', file: 'events',
    what: 'recordAccess 写库但返回值说没更新（true/false 反向）',
    find: 'return { ok: true, updatesUserAccess: updates, actor, accessSource: source, at }',
    replace: 'return { ok: true, updatesUserAccess: false, actor, accessSource: source, at }',
  },
  {
    id: 'B3-E14', batch: 2, kind: 'impl', file: 'events',
    what: 'restore 返回 restored 列表但不真正写库（库层缺失）',
    find: '"UPDATE memories SET status = \'active\', dormant_since = NULL WHERE id = ?"',
    replace: '"UPDATE memories SET status = \'active\', dormant_since = NULL WHERE id = ? AND 1=0"',
  },
  {
    id: 'B3-P03', batch: 2, kind: 'impl', file: 'epistemic',
    what: 'approveEpistemic 返回 to=confirmed 但库里没改（返回层 vs 库层）',
    find: '"UPDATE memories SET epistemic_status = \'confirmed\', last_verified_at = ? WHERE id = ?"',
    replace: '"UPDATE memories SET epistemic_status = \'confirmed\', last_verified_at = ? WHERE id = ? AND 1=0"',
  },
  {
    id: 'B3-M04', batch: 2, kind: 'impl', file: 'memory',
    what: 'dedupeOrMerge 返回 action=merge 但不执行合并 UPDATE（库层缺失）',
    find: 's_strength = ?, memory_strength = ?, r_strength = ?, detail = ? WHERE id = ?`)',
    replace: 's_strength = ?, memory_strength = ?, r_strength = ?, detail = ? WHERE id = ? AND 1=0`)',
  },
  {
    id: 'B3-M05', batch: 2, kind: 'impl', file: 'memory',
    what: 'dedupeOrMerge 合并后返回**旧行**（merged 与库不一致）',
    find: "const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(ex.id)",
    replace: 'const row = ex',
  },
  {
    id: 'B3-T03', batch: 2, kind: 'impl', file: 'retention',
    what: 'retentionOf 优先读 r_strength 而不是 memory_strength（别名与权威列分歧）',
    find: 'memory?.memory_strength ?? memory?.r_strength ??',
    replace: 'memory?.r_strength ?? memory?.memory_strength ??',
  },

  // ══════════════════════════════════════════════════════════
  // v13：攻"通用对账 / 读列优先级 / 作业锚点三支 / 返回 vs 库"
  // ══════════════════════════════════════════════════════════
  {
    id: 'B4-M06', batch: 2, kind: 'impl', file: 'memory',
    what: '合并返回"字段齐全但全是默认值"的对象（骗通用对账）',
    find: "return { action: 'merge', merged: rowToMemory(row), row }",
    replace: "return { action: 'merge', merged: { id: row.id, gist: '', detail: '', status: 'active' }, row }",
  },
  {
    id: 'B4-M07', batch: 2, kind: 'impl', file: 'memory',
    what: 'rowToMemory 返回对象多出库里没有的键',
    find: '    halfLifeDays: row.half_life_days,',
    replace: '    halfLifeDays: row.half_life_days,\n    ghostKey: 1,',
  },
  {
    id: 'B4-M08', batch: 2, kind: 'impl', file: 'memory',
    what: 'rowToMemory 把库里的 NULL 映射成空串（NULL vs "" 不一致）',
    find: '    detail: row.detail,',
    replace: "    detail: row.detail ?? '',",
  },
  {
    id: 'B4-M09', batch: 2, kind: 'impl', file: 'memory',
    what: '合并返回体里 memoryStrength 被写成 0（与库不符）',
    find: "    return { action: 'merge', merged: rowToMemory(row), row }",
    replace: "    return { action: 'merge', merged: { ...rowToMemory(row), memoryStrength: 0 }, row }",
  },
  {
    id: 'B4-T04', batch: 2, kind: 'impl', file: 'retention',
    what: 'retentionFactor：先 clamp 再除归一化系数（顺序反转）',
    find: 'return clamp01(Number(strength) / divisor)',
    replace: 'return clamp01(Number(strength)) / divisor',
  },
  {
    id: 'B4-T05', batch: 2, kind: 'impl', file: 'retention',
    what: 'retentionOf 只认 memory_strength，不再回退 r_strength',
    find: 'memory?.memory_strength ?? memory?.r_strength ?? memory?.memoryStrength ?? memory?.rStrength ?? 0,',
    replace: 'memory?.memory_strength ?? 0,',
  },
  {
    id: 'B4-E15', batch: 2, kind: 'impl', file: 'events',
    what: '作业锚点只取 created_at（另两支被删）',
    find: '    const anchor = Math.max(\n      new Date(row.created_at ?? 0).getTime(),\n      new Date(row.last_user_accessed_at ?? 0).getTime(),\n      new Date(row.last_reinforced_at ?? 0).getTime(),\n    )',
    replace: '    const anchor = Math.max(new Date(row.created_at ?? 0).getTime())',
  },
  {
    id: 'B4-E16', batch: 2, kind: 'impl', file: 'events',
    what: '作业锚点用 min 而不是 max（取最早时间）',
    find: 'const anchor = Math.max(',
    replace: 'const anchor = Math.min(',
  },
  {
    id: 'B4-E17', batch: 2, kind: 'impl', file: 'events',
    what: '作业锚点：created_at 缺失时当成"现在"（永不沉睡）',
    find: '      new Date(row.created_at ?? 0).getTime(),',
    replace: '      new Date(row.created_at ?? nowMs).getTime(),',
  },
  {
    id: 'B4-E18', batch: 2, kind: 'impl', file: 'events',
    what: 'restore 实际恢复全部，但返回值只报第一条（返回层漏报）',
    find: '    done.push(String(id))',
    replace: '    if (done.length === 0) done.push(String(id))',
  },
  {
    id: 'B4-E19', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle 库已改但返回空数组（返回层漏报）',
    find: 'return { toDormant, toArchived }',
    replace: 'return { toDormant: [], toArchived: [] }',
  },
  {
    id: 'B4-P05', batch: 2, kind: 'impl', file: 'epistemic',
    what: 'approveEpistemic 返回 from 写成常量 observed（库里的旧值没读）',
    find: 'from: row.epistemic_status,',
    replace: "from: 'observed',",
  },

  // ══════════════════════════════════════════════════════════
  // v14：攻"派生字段白名单 / NULL 保真 / 集合相等 / 反向控制 / from 对账"
  // ══════════════════════════════════════════════════════════
  {
    id: 'B5-M10', batch: 2, kind: 'impl', file: 'memory',
    what: 'rowToMemory 多带一个"看起来像派生字段"的键 displayName',
    find: '    dormantSince: row.dormant_since,',
    replace: '    displayName: row.gist,\n    dormantSince: row.dormant_since,',
  },
  {
    id: 'B5-M11', batch: 2, kind: 'impl', file: 'memory',
    what: 'rowToMemory 多带 cacheKey（另一个派生样字段）',
    find: '    halfLifeDays: row.half_life_days,',
    replace: '    cacheKey: row.id,\n    halfLifeDays: row.half_life_days,',
  },
  {
    id: 'B5-M12', batch: 2, kind: 'impl', file: 'memory',
    what: 'rowToMemory 只对 detail 保真，last_reinforced_at 的 NULL 被填成 0',
    find: '    lastReinforcedAt: row.last_reinforced_at,',
    replace: '    lastReinforcedAt: row.last_reinforced_at ?? 0,',
  },
  {
    id: 'B5-M13', batch: 2, kind: 'impl', file: 'memory',
    what: '合并返回体多带 cacheKey（对账只查 DB 列时会被放过）',
    find: "    return { action: 'merge', merged: rowToMemory(row), row }",
    replace: "    return { action: 'merge', merged: { ...rowToMemory(row), cacheKey: row.id }, row }",
  },
  {
    id: 'B5-E20', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle 的 toDormant 返回重复 id（集合相等 vs 数组相等）',
    find: '      toDormant.push(row.id)',
    replace: '      toDormant.push(row.id, row.id)',
  },
  {
    id: 'B5-E22', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle 的 toArchived 返回重复 id',
    find: '      toArchived.push(row.id)',
    replace: '      toArchived.push(row.id, row.id)',
  },
  {
    id: 'B5-E21', batch: 2, kind: 'impl', file: 'events',
    what: '反向控制失效：无到期时仍写一条 status 事件',
    find: '  return { toDormant, toArchived }',
    replace: "  recordEvent(db, { memoryId: '__noop__', kind: 'status', at, payload: { from: null, to: null } })\n  return { toDormant, toArchived }",
  },
  {
    id: 'B5-P06', batch: 2, kind: 'impl', file: 'epistemic',
    what: "approveEpistemic 的 from 读成 to 的值（'confirmed'）",
    find: 'from: row.epistemic_status,',
    replace: "from: 'confirmed',",
  },

  // ══════════════════════════════════════════════════════════
  // v15：攻"判据本身有没有被写宽"——允许集反推 / 键集相等 / 数组卫生 / 正向基线
  // ══════════════════════════════════════════════════════════
  {
    id: 'B6-M14', batch: 2, kind: 'impl', file: 'memory',
    what: 'rowToMemory 绕过 VIEW_ALIAS 硬塞 displayName（适配器多键）',
    find: '    ...Object.fromEntries(Object.entries(VIEW_ALIAS).map(([k, col]) => [k, row[col]])),',
    replace: '    ...Object.fromEntries(Object.entries(VIEW_ALIAS).map(([k, col]) => [k, row[col]])),\n    displayName: row.gist,',
  },
  {
    id: 'B6-M15', batch: 2, kind: 'impl', file: 'memory',
    what: 'rowToMemory 绕过 VIEW_ALIAS 硬塞 cacheKey',
    find: '    ...Object.fromEntries(Object.entries(VIEW_ALIAS).map(([k, col]) => [k, row[col]])),',
    replace: '    ...Object.fromEntries(Object.entries(VIEW_ALIAS).map(([k, col]) => [k, row[col]])),\n    cacheKey: row.id,',
  },
  {
    id: 'B6-M16', batch: 2, kind: 'impl', file: 'memory',
    what: '合并返回体**少**一个键（删掉 detail）——键集相等应当红',
    find: "    return { action: 'merge', merged: rowToMemory(row), row }",
    replace: '    const __m = rowToMemory(row)\n    delete __m.detail\n    return { action: \'merge\', merged: __m, row }',
  },
  {
    id: 'B6-P07', batch: 2, kind: 'impl', file: 'epistemic',
    what: 'approveEpistemic 返回体多带一个键（返回值是否有键集断言）',
    find: "return { ok: true, id: String(id), from: row.epistemic_status, to: 'confirmed', evidence: ev }",
    replace: "return { ok: true, id: String(id), from: row.epistemic_status, to: 'confirmed', evidence: ev, cacheKey: 'x' }",
  },
  {
    id: 'B6-E23', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle 的 toDormant 返回 [id, String(id)]（字符串化重复）',
    find: '      toDormant.push(row.id)',
    replace: '      toDormant.push(row.id, `${row.id}`)',
  },
  {
    id: 'B6-E24', batch: 2, kind: 'impl', file: 'events',
    what: 'restore 恒拒（正向基线是否还在）',
    find: "    if (row.status !== 'archived') {",
    replace: '    if (true) {',
  },
  {
    id: 'B6-E26', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle 的 toDormant 塞 null（元素类型断言）',
    find: '      toDormant.push(row.id)',
    replace: '      toDormant.push(null)',
  },

  // ══════════════════════════════════════════════════════════
  // v16：攻 VIEW_ALIAS（已搬进实现侧）/ 枚举查重 / 返回体键集 / 形状稳定性
  // ══════════════════════════════════════════════════════════
  {
    id: 'B7-A01', batch: 2, kind: 'impl', file: 'memory',
    what: 'VIEW_ALIAS 加第二条别名（displayName → gist）',
    find: "export const VIEW_ALIAS = Object.freeze({ type: 'memory_type' })",
    replace: "export const VIEW_ALIAS = Object.freeze({ type: 'memory_type', displayName: 'gist' })",
  },
  {
    id: 'B7-A02', batch: 2, kind: 'impl', file: 'memory',
    what: 'VIEW_ALIAS 去掉 Object.freeze（可变 = 运行时能被悄悄加宽）',
    find: "export const VIEW_ALIAS = Object.freeze({ type: 'memory_type' })",
    replace: "export const VIEW_ALIAS = { type: 'memory_type' }",
  },
  {
    id: 'B7-A03', batch: 2, kind: 'impl', file: 'memory',
    what: 'VIEW_ALIAS 的映射改成不存在的列 memory_type_x',
    find: "export const VIEW_ALIAS = Object.freeze({ type: 'memory_type' })",
    replace: "export const VIEW_ALIAS = Object.freeze({ type: 'memory_type_x' })",
  },
  {
    id: 'B7-A04', batch: 2, kind: 'impl', file: 'memory',
    what: "VIEW_ALIAS 把 type 映射到 gist（值不是真别名）",
    find: "export const VIEW_ALIAS = Object.freeze({ type: 'memory_type' })",
    replace: "export const VIEW_ALIAS = Object.freeze({ type: 'gist' })",
  },
  {
    id: 'B7-V01', batch: 2, kind: 'impl', file: 'values',
    what: 'STATUS_VALUES 加一个重复值（长度 +1）',
    find: "export const STATUS_VALUES = ['candidate', 'active', 'dormant', 'superseded', 'archived', 'deleted']",
    replace: "export const STATUS_VALUES = ['candidate', 'active', 'dormant', 'superseded', 'archived', 'deleted', 'active']",
  },
  {
    id: 'B7-V02', batch: 2, kind: 'impl', file: 'values',
    what: 'STATUS_VALUES 前两个值互换顺序（集合不变、顺序变）',
    find: "export const STATUS_VALUES = ['candidate', 'active', 'dormant', 'superseded', 'archived', 'deleted']",
    replace: "export const STATUS_VALUES = ['active', 'candidate', 'dormant', 'superseded', 'archived', 'deleted']",
  },
  {
    id: 'B7-V03', batch: 2, kind: 'impl', file: 'values',
    what: 'MEMORY_TYPES 改成非数组（逗号串）',
    find: "export const MEMORY_TYPES = ['episodic', 'semantic', 'social', 'procedural', 'affective', 'prospective', 'identity']",
    replace: "export const MEMORY_TYPES = 'episodic,semantic,social,procedural,affective,prospective,identity'",
  },
  {
    id: 'B7-P08', batch: 2, kind: 'impl', file: 'epistemic',
    what: 'approveEpistemic 返回体**少**一个键（删掉 evidence）',
    find: "return { ok: true, id: String(id), from: row.epistemic_status, to: 'confirmed', evidence: ev }",
    replace: "return { ok: true, id: String(id), from: row.epistemic_status, to: 'confirmed' }",
  },
  {
    id: 'B7-E27', batch: 2, kind: 'impl', file: 'events',
    what: 'restore 返回体多带一个键',
    find: 'return { ok: true, restored: done }',
    replace: "return { ok: true, restored: done, cacheKey: 'x' }",
  },
  {
    id: 'B7-E28', batch: 2, kind: 'impl', file: 'events',
    what: 'applyLifecycle 返回体少一个键（删掉 toArchived）',
    find: 'return { toDormant, toArchived }',
    replace: 'return { toDormant }',
  },
  {
    id: 'B7-C08', batch: 2, kind: 'impl', file: 'consolidation',
    what: '形状不稳定：canReconsolidate 只在拒绝时多返回一个 code 字段',
    find: 'return { allowed: reasons.length === 0, reasons }',
    replace: "return reasons.length ? { allowed: false, reasons, code: 'DENIED' } : { allowed: true, reasons }",
  },

  // ══════════════════════════════════════════════════════════
  // 批 3（v17）：六路检索——通道 L/V/G、报告、管线顺序、三档投影
  // ══════════════════════════════════════════════════════════
  {
    id: 'C3-L01', batch: 3, kind: 'impl', file: 'channels',
    what: 'L 通道只读 unicode61 索引（trigram 建而不用）',
    find: "    for (const r of db.prepare('SELECT memory_id FROM memory_fts_tri WHERE memory_fts_tri MATCH ? LIMIT 200').all(quotePhrase(q))) {\n      bump(r.memory_id, 1)\n    }\n",
    replace: '',
  },
  {
    id: 'C3-L02', batch: 3, kind: 'impl', file: 'channels',
    what: 'L 通道不读 2-gram 表（2 字中文查询只能走这里）',
    find: '  if (grams.length) {',
    replace: '  if (false) {',
  },
  {
    id: 'C3-L03', batch: 3, kind: 'impl', file: 'channels',
    what: 'L 通道长度归一方向反转（长文优先）',
    find: '    const norm = 1 - b + b * (len / avgLen)',
    replace: '    const norm = 1 - b + b * (avgLen / (len || 1))',
  },
  {
    id: 'C3-V01', batch: 3, kind: 'impl', file: 'channels',
    what: 'V 通道：无 embedding 的候选不再退化退出（按 0 分参与）',
    find: '    if (!Array.isArray(v) || !v.length) continue // 退化退出',
    replace: '    if (!Array.isArray(v)) continue\n    if (!v.length) { hits.push({ id: String(m.id ?? m.memoryId ?? m.memory_id), score: 0 }); continue }',
  },
  {
    id: 'C3-V02', batch: 3, kind: 'impl', file: 'channels',
    what: 'V 通道：cos = 0 的候选被丢弃（真实向量不得丢）',
    find: '    hits.push({ id: String(m.id ?? m.memoryId ?? m.memory_id), score: Math.max(-1, Math.min(1, s)) })',
    replace: '    if (s !== 0) hits.push({ id: String(m.id ?? m.memoryId ?? m.memory_id), score: Math.max(-1, Math.min(1, s)) })',
  },
  {
    id: 'C3-G01', batch: 3, kind: 'impl', file: 'channels',
    what: 'G 通道：graphHops=0 时仍然展开（默认关闭失效）',
    find: '  if (!db || !seeds.length || hops <= 0) return { enabled: hops > 0 && seeds.length > 0, hits: [] }',
    replace: '  if (!db || !seeds.length) return { enabled: false, hits: [] }',
  },
  {
    id: 'C3-G02', batch: 3, kind: 'impl', file: 'channels',
    what: 'G 通道：边权 0.35 的 >= 改成 >（0.35 被丢）',
    find: '    if (!(w >= edgeMin)) continue',
    replace: '    if (!(w > edgeMin)) continue',
  },
  {
    id: 'C3-G03', batch: 3, kind: 'impl', file: 'channels',
    what: 'G 通道：弱边覆盖强边（不做 max 合并）',
    find: '    weights.set(to, Math.max(weights.get(to) ?? 0, w))',
    replace: '    weights.set(to, w)',
  },
  {
    id: 'C3-G04', batch: 3, kind: 'impl', file: 'channels',
    what: 'G 通道：不排除 seed 自身（自环也算命中）',
    find: '    if (seeds.includes(to)) continue\n',
    replace: '',
  },
  {
    id: 'C3-R01', batch: 3, kind: 'impl', file: 'channels',
    what: 'runChannels：未启用的通道也把 hits 放进报告',
    find: '    channels[name] = { enabled: on, hits: on ? hits : [] }',
    replace: '    channels[name] = { enabled: on, hits }',
  },
  {
    id: 'C3-R02', batch: 3, kind: 'impl', file: 'channels',
    what: 'runChannels：enabled 用"有命中"冒充（启用但没命中被误报为未启用）',
    find: '    const on = Boolean(configured && wants(name))',
    replace: '    const on = Boolean(configured && wants(name) && hits.length > 0)',
  },
  {
    id: 'C3-R03', batch: 3, kind: 'impl', file: 'channels',
    what: 'runChannels：单通道故障不再被 catch（拖垮整次召回）',
    find: '      } catch (e) {\n        faults.push({ channel: name, message: String(e && e.message ? e.message : e) })\n      }',
    replace: '      } catch (e) {\n        throw e\n      }',
  },
  {
    id: 'C3-T01', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'PIPELINE_ORDER 把 final_min 与 top_k 顺序对调',
    find: "export const PIPELINE_ORDER = Object.freeze(['fuse', 'admit', 'interference', 'mmr', 'final_min', 'top_k'])",
    replace: "export const PIPELINE_ORDER = Object.freeze(['fuse', 'admit', 'interference', 'mmr', 'top_k', 'final_min'])",
  },
  {
    id: 'C3-T02', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'applyPrecision 降档顺序：detail 先于 quote',
    find: "    for (const tier of ['quote', 'detail', 'gist']) {",
    replace: "    for (const tier of ['detail', 'quote', 'gist']) {",
  },
  {
    id: 'C3-T03', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'applyPrecision：detail 配额不递减（每轮多张）',
    find: '      if (tier === \'detail\') detailQuota -= 1',
    replace: '      if (tier === \'detail\') detailQuota += 0',
  },
  {
    id: 'C3-T04', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'timeChannel：区间上界 <= 改成 <（端点被排除）',
    find: '      return Number.isFinite(t) && t >= from && t <= to',
    replace: '      return Number.isFinite(t) && t >= from && t < to',
  },
  {
    id: 'C3-T05', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'prospectiveChannel：未到期判定 due > now 改成 >=（到期当刻仍算）',
    find: '    return status === \'open\' && Number.isFinite(due) && due > now && ids.has(String(i.memory_id ?? i.memoryId))',
    replace: '    return status === \'open\' && Number.isFinite(due) && due >= now && ids.has(String(i.memory_id ?? i.memoryId))',
  },
  {
    id: 'C3-T06', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'affectChannel：异号/零 valence 也算 A 通道命中',
    find: '  return toRankMap(scored.filter((s) => s.same).map((s) => s.id))',
    replace: '  return toRankMap(scored.map((s) => s.id))',
  },
  {
    id: 'C3-K01', batch: 3, kind: 'impl', file: 'recall',
    what: 'rank：输出改为按 base 降序（不再按 final 重排）',
    find: '  const pinnedFirst = [\n    ...computed.filter((x) => x.pinned).sort((a, b) => b.final - a.final),\n    ...computed.filter((x) => !x.pinned).sort((a, b) => b.final - a.final),\n  ]',
    replace: '  const pinnedFirst = [\n    ...computed.filter((x) => x.pinned).sort((a, b) => b.final - a.final),\n    ...computed.filter((x) => !x.pinned).sort((a, b) => b.base - a.base),\n  ]',
  },
  {
    id: 'C3-K02', batch: 3, kind: 'impl', file: 'recall',
    what: 'rank：先占 topK 名额再判 finalMin（低分挤掉高分）',
    find: '    const passes = x.final >= finalMin && injectedCount < topK\n    if (passes) injectedCount += 1',
    replace: '    const quota = injectedCount < topK\n    if (quota) injectedCount += 1\n    const passes = quota && x.final >= finalMin',
  },
  {
    id: 'C3-K03', batch: 3, kind: 'impl', file: 'recall',
    what: 'rank：置顶加成写到所有候选身上（改他人 final）',
    find: '    if (intentionHit) final = Math.min(1, final + 0.10)',
    replace: '    if (intentionHit) { for (const x of computed) x.final = Math.min(1, x.final + 0.10); final = Math.min(1, final + 0.10) }',
  },

  // ══════════════════════════════════════════════════════════
  // v18：攻"混合候选元素个数 / faults 可观测 / 声明-行为一致 / 配额 / 顺序"
  // ══════════════════════════════════════════════════════════
  {
    id: 'D3-V02', batch: 3, kind: 'impl', file: 'channels',
    what: 'V 通道 hits 里混入重复 id（元素个数/无重复是否被断言）',
    find: '  return { enabled: hits.length > 0, hits: hits.slice(0, limit) }',
    replace: '  return { enabled: hits.length > 0, hits: hits.slice(0, limit).concat(hits.slice(0, 1)) }',
  },
  {
    id: 'D3-R04', batch: 3, kind: 'impl', file: 'channels',
    what: 'runChannels：catch 里不再记录 faults（不抛但仍要可观测）',
    find: "      } catch (e) {\n        faults.push({ channel: name, message: String(e && e.message ? e.message : e) })\n      }",
    replace: '      } catch (e) {\n      }',
  },
  {
    id: 'D3-T07', batch: 3, kind: 'impl', file: 'retrieval',
    what: "T 通道声明改半开区间（interval: 'half_open'），行为不变",
    find: "tiebreak: 'closest_to_anchor_center', interval: 'closed' }),",
    replace: "tiebreak: 'closest_to_anchor_center', interval: 'half_open' }),",
  },
  {
    id: 'D3-T08', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'detail 每轮配额改成 2 张',
    find: '  let detailQuota = Number(opts.detailPerTurn ?? 1)',
    replace: '  let detailQuota = Number(opts.detailPerTurn ?? 2)',
  },
  {
    id: 'D3-T09', batch: 3, kind: 'impl', file: 'retrieval',
    what: '超额度的 detail 直接丢弃（不降档到 gist）',
    find: '        if (detailQuota <= 0) continue',
    replace: "        if (detailQuota <= 0) return { id: idOf(item), tier: null, text: '', injected: false }",
  },
  {
    id: 'D3-K05', batch: 3, kind: 'impl', file: 'recall',
    what: 'finalMin 的 >= 改成 >（恰好达标的被排除）',
    find: '    const passes = x.final >= finalMin && injectedCount < topK',
    replace: '    const passes = x.final > finalMin && injectedCount < topK',
  },
  {
    id: 'D3-G05', batch: 3, kind: 'impl', file: 'channels',
    what: 'G 通道排序方向反转（弱边先出）',
    find: '    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))',
    replace: '    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id))',
  },
  {
    id: 'D3-T10', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'T 通道排序反转（离锚心最远的先出）',
    find: '    .sort((x, y) => Math.abs(new Date(x.occurred_at ?? x.occurredAt).getTime() - center)\n      - Math.abs(new Date(y.occurred_at ?? y.occurredAt).getTime() - center))',
    replace: '    .sort((x, y) => Math.abs(new Date(y.occurred_at ?? y.occurredAt).getTime() - center)\n      - Math.abs(new Date(x.occurred_at ?? x.occurredAt).getTime() - center))',
  },
  {
    id: 'D3-L04', batch: 3, kind: 'impl', file: 'channels',
    what: 'L 通道 limit 失效（返回 200 条）',
    find: '  return hits.slice(0, Number(limit) || 20)',
    replace: '  return hits.slice(0, 200)',
  },
  {
    id: 'D3-P01', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'P 通道不再对同一 memory_id 去重',
    find: '    .filter((id, idx, arr) => arr.indexOf(id) === idx)',
    replace: '    .filter(() => true)',
  },

  // ══════════════════════════════════════════════════════════
  // v19：攻"声明↔行为成对 / 名次连续性 / limit 对照 / valueRangeStage"
  // ══════════════════════════════════════════════════════════
  {
    id: 'E3-T11', batch: 3, kind: 'impl', file: 'retrieval',
    what: "只改声明：tiebreak 改成 'earliest_first' 但行为仍是 closest（不一致）→ 应红",
    find: "tiebreak: 'closest_to_anchor_center', interval: 'closed' }),",
    replace: "tiebreak: 'earliest_first', interval: 'closed' }),",
  },
  {
    id: 'E3-T12', batch: 3, kind: 'impl', file: 'retrieval',
    what: "声明与行为一起改成自洽的 'earliest_first'（**合法变更，应绿**）",
    find: "tiebreak: 'closest_to_anchor_center', interval: 'closed' }),",
    replace: "tiebreak: 'earliest_first', interval: 'closed' }),",
    also: [{
      file: 'retrieval',
      find: '    .sort((x, y) => Math.abs(new Date(x.occurred_at ?? x.occurredAt).getTime() - center)\n      - Math.abs(new Date(y.occurred_at ?? y.occurredAt).getTime() - center))',
      replace: '    .sort((x, y) => new Date(x.occurred_at ?? x.occurredAt).getTime()\n      - new Date(y.occurred_at ?? y.occurredAt).getTime())',
    }],
  },
  {
    id: 'E3-P02', batch: 3, kind: 'impl', file: 'retrieval',
    what: '名次从 0 开始（toRankMap 里 i+1 → i）：名次连续性断裂',
    find: '  entries.forEach((id, i) => out.set(String(id), i + 1))',
    replace: '  entries.forEach((id, i) => out.set(String(id), i))',
  },
  {
    id: 'E3-L05', batch: 3, kind: 'impl', file: 'channels',
    what: 'L 通道恒最多返回 3 条（忽略 limit=99 的对照）',
    find: '  return hits.slice(0, Number(limit) || 20)',
    replace: '  return hits.slice(0, Math.min(Number(limit) || 20, 3))',
  },
  {
    id: 'E3-S01', batch: 3, kind: 'impl', file: 'retrieval',
    what: "删掉 CHANNEL_IMPL.L 的 valueRangeStage（声明缺阶段标注）",
    find: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 1.0 }),",
    replace: "source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), weight: 1.0 }),",
  },
  {
    id: 'E3-S02', batch: 3, kind: 'impl', file: 'retrieval',
    what: "valueRangeStage 改成 'raw_score'（与 valueRange 语义不符）",
    find: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 1.0 }),",
    replace: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'raw_score', valueRangeMaxRank: 61, weight: 1.0 }),",
  },

  // ══════════════════════════════════════════════════════════
  // v20：攻"逐通道键集 / 端点反推 / 参数驱动 / A12 成对 / 逐字大小写"
  // ══════════════════════════════════════════════════════════
  {
    id: 'F3-C01', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'CHANNEL_IMPL.L 多挂一个未登记键 mystery',
    find: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 1.0 }),",
    replace: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 1.0, mystery: 1 }),",
  },
  {
    id: 'F3-C02', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'CHANNEL_IMPL.L 删掉必需键 kind',
    find: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null,",
    replace: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', feature: null,",
  },
  {
    id: 'F3-C03', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'valueRangeMaxRank 改成 0',
    find: 'valueRangeStage: \'rrf_rank_score\', valueRangeMaxRank: 61, weight: 0.6,',
    replace: 'valueRangeStage: \'rrf_rank_score\', valueRangeMaxRank: 0, weight: 0.6,',
  },
  {
    id: 'F3-C05', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'valueRange 端点与 (k, maxRank) 不符（L 的下界改成 1/122）',
    find: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]),",
    replace: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 122, 1 / 61]),",
  },
  {
    id: 'F3-C06', batch: 3, kind: 'impl', file: 'values',
    what: 'rrfK 参数 60 → 61（端点断言必须随之变化）',
    find: "export const RECALL = { normalThreshold: 0.15, fuzzyThreshold: 0.10, fuzzyMaxItems: 1, fuzzyMaxChars: 160, rrfK: 60 }",
    replace: "export const RECALL = { normalThreshold: 0.15, fuzzyThreshold: 0.10, fuzzyMaxItems: 1, fuzzyMaxChars: 160, rrfK: 61 }",
  },
  {
    id: 'F3-C07', batch: 3, kind: 'impl', file: 'amb',
    what: '删掉 doc-ambiguities.md 的 A12 条目（但保留 valueRangeStage 字段）',
    find: '### A12. 通道输出的是**原始相似度**还是**RRF 名次分**\n',
    replace: '',
  },
  {
    id: 'F3-C08', batch: 3, kind: 'impl', file: 'retrieval',
    what: "valueRangeStage 改成大写 'RRF_RANK_SCORE'（逐字 vs 大小写不敏感）",
    find: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score',",
    replace: "  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'RRF_RANK_SCORE',",
  },
  {
    id: 'F3-C09', batch: 3, kind: 'impl', file: 'retrieval',
    what: "只改 T 通道的 valueRangeStage 成 'raw_score'（验证逐条覆盖，不只测 L）",
    find: "feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 0.8,",
    replace: "feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'raw_score', valueRangeMaxRank: 61, weight: 0.8,",
  },
  {
    id: 'F3-C10', batch: 3, kind: 'impl', file: 'retrieval',
    what: 'V 通道的 valueRangeMaxRank 改成 121（与端点不符）',
    find: "  V: Object.freeze({ source: 'cosine top-k（无 embedding 自动退化）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61,",
    replace: "  V: Object.freeze({ source: 'cosine top-k（无 embedding 自动退化）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 121,",
  },

  // ══════════════════════════════════════════════════════════
  // 批 4（v21）：§6.3–§6.6 人格——情绪衰减/四闸/关系阶段/幂等键/漂移
  // ══════════════════════════════════════════════════════════
  {
    id: 'E4-01', batch: 4, kind: 'impl', file: 'emotion',
    what: 'applyEmotion：把 S_target 换成 0（不回落到基线）',
    find: '    next[dim] = clamp01(target[dim] + (state[dim] + E - target[dim]) * factor)',
    replace: '    next[dim] = clamp01((state[dim] + E) * factor)',
  },
  {
    id: 'E4-02', batch: 4, kind: 'impl', file: 'emotion',
    what: 'applyEmotion：把 +E 移到衰减之后（先衰减再加冲击）',
    find: '    next[dim] = clamp01(target[dim] + (state[dim] + E - target[dim]) * factor)',
    replace: '    next[dim] = clamp01(target[dim] + (state[dim] - target[dim]) * factor + E)',
  },
  {
    id: 'E4-03', batch: 4, kind: 'impl', file: 'emotion',
    what: 'applyEmotion：h 换成常数 12（忽略逐维半衰期表）',
    find: '    const h = Number(AFFECT_HALF_LIFE[dim] ?? payload.halfLife ?? 0)  // 逐维声明优先',
    replace: '    const h = 12',
  },
  {
    id: 'E4-04', batch: 4, kind: 'impl', file: 'emotion',
    what: 'dominantNext：迟滞的严格 > 改成 >=',
    find: '  if (candI > curI * h) return',
    replace: '  if (candI >= curI * h) return',
  },
  {
    id: 'E4-05', batch: 4, kind: 'impl', file: 'emotion',
    what: 'dominantNext：破门去掉"反效价"约束',
    find: '  if (opposite && candI >= breakThrough) {',
    replace: '  if (candI >= breakThrough) {',
  },
  {
    id: 'E4-06', batch: 4, kind: 'impl', file: 'emotion',
    what: 'dominantNext：安全闸被绕过（safe 判断失效）',
    find: '  if (!safe) return { emotion: curEmotion, switched: false, intensity: curI, reason: \'safety_veto\' }',
    replace: '  if (false) return { emotion: curEmotion, switched: false, intensity: curI, reason: \'safety_veto\' }',
  },
  {
    id: 'E4-07', batch: 4, kind: 'impl', file: 'emotion',
    what: 'intensity：用 congruence 而不是 |congruence|',
    find: '  const congruence = Math.abs(Number(o.congruence ?? 0))',
    replace: '  const congruence = Number(o.congruence ?? 0)',
  },
  {
    id: 'E4-08', batch: 4, kind: 'impl', file: 'emotion',
    what: 'traitGain：斜率 0.6 改成 0.5',
    find: '  return TRAIT_GAIN.base + TRAIT_GAIN.slope * clamp01(v)',
    replace: '  return TRAIT_GAIN.base + 0.5 * clamp01(v)',
  },
  {
    id: 'R4-01', batch: 4, kind: 'impl', file: 'relation',
    what: 'relationStage：第一档的合取改析取',
    find: '  if (s.familiarity >= 0.10 && ev.socialMemories >= 1) promote = 1',
    replace: '  if (s.familiarity >= 0.10 || ev.socialMemories >= 1) promote = 1',
  },
  {
    id: 'R4-02', batch: 4, kind: 'impl', file: 'relation',
    what: 'relationStage：证据跨度 >=7 改成 >7',
    find: 'ev.count >= 3 && ev.spanDays >= 7) promote = 2',
    replace: 'ev.count >= 3 && ev.spanDays > 7) promote = 2',
  },
  {
    id: 'R4-03', batch: 4, kind: 'impl', file: 'relation',
    what: 'relationStage：熟悉→亲近的回退目标写成"认识"（应为"熟悉"）',
    find: '  if (idx === 3 && s.closeness < 0.45) idx = 2   // 熟悉→亲近 回退到熟悉',
    replace: '  if (idx === 3 && s.closeness < 0.45) idx = 1',
  },
  {
    id: 'R4-04', batch: 4, kind: 'impl', file: 'relation',
    what: 'recordRelationshipEvent：幂等键少了 event_kind',
    find: '                          WHERE person_id = ? AND evidence_id = ? AND event_kind = ? LIMIT 1`)',
    replace: '                          WHERE person_id = ? AND evidence_id = ? LIMIT 1`)',
    also: [{
      file: 'relation',
      find: '    .get(personId, evidenceId, kind)',
      replace: '    .get(personId, evidenceId)',
    }],
  },
  {
    id: 'R4-05', batch: 4, kind: 'impl', file: 'values',
    what: 'closeness 半衰期 90 → 60 天',
    find: '  closeness: { gain: 0.02, loss: 0.05, halfLifeDays: 90, decay: true },',
    replace: '  closeness: { gain: 0.02, loss: 0.05, halfLifeDays: 60, decay: true },',
  },
  {
    id: 'R4-06', batch: 4, kind: 'impl', file: 'relation',
    what: 'decayRelation：对"不衰减"的维也按 90 天衰减',
    find: '    if (H === null) continue',
    replace: '    if (H === null) { after[dim] = clamp01(before[dim] * Math.pow(0.5, days / 90)); continue }',
  },
  {
    id: 'P4-01', batch: 4, kind: 'impl', file: 'persona',
    what: 'planDrift：单次上限只截上不截下（负数不截断）',
    find: '  const capped = Math.sign(delta) * Math.min(Math.abs(delta), single)',
    replace: '  const capped = Math.min(delta, single)',
  },
  {
    id: 'P4-02', batch: 4, kind: 'impl', file: 'persona',
    what: 'usedWindow：窗口不累计（used 恒 0）',
    find: '    .reduce((s, r) => s + Math.abs((Number(r.new_value) || 0) - (Number(r.old_value) || 0)), 0)',
    replace: '    .reduce(() => 0, 0)',
  },
  {
    id: 'P4-03', batch: 4, kind: 'impl', file: 'persona',
    what: 'applyDrift：evolution_enabled=0 时仍然写库',
    find: "  if (Number(row.evolution_enabled ?? 0) === 0) return { ok: false, applied: 0, reason: 'locked' }",
    replace: "  if (false) return { ok: false, applied: 0, reason: 'locked' }",
  },
  {
    id: 'P4-04', batch: 4, kind: 'impl', file: 'persona',
    what: 'applyDrift：不写 trait_history（不可回滚）',
    find: '  db.prepare(`INSERT INTO trait_history (id, dim, old_value, new_value, evidence, version, created_at)',
    replace: '  if (false) db.prepare(`INSERT INTO trait_history (id, dim, old_value, new_value, evidence, version, created_at)',
  },

  // ══════════════════════════════════════════════════════════
  // v22：攻"差分用例 / 读错列被 catch 吞 / A13 成对反向 / 窗口边界"
  // ══════════════════════════════════════════════════════════
  {
    id: 'G4-01', batch: 4, kind: 'impl', file: 'persona',
    what: 'usedWindow：读不存在的列（值恒 0，等于窗口永远空）',
    find: '    .filter((r) => inWindow(Number(new Date(r.created_at ?? 0).getTime()) || 0))',
    replace: '    .filter((r) => inWindow(Number(new Date(r.no_such_column ?? 0).getTime()) || 0))',
  },
  {
    id: 'G4-02', batch: 4, kind: 'impl', file: 'persona',
    what: 'usedWindow **默认参数**改成 60 天（45 天样本应红）',
    find: 'export function usedWindow(rows, nowMs, window = DRIFT_WINDOW) {',
    replace: "export function usedWindow(rows, nowMs, window = { days: 60, interval: 'closed' }) {",
  },
  {
    id: 'G4-03', batch: 4, kind: 'impl', file: 'emotion',
    what: '保留 A13 但 classifyEmotion 不再导出（成对断言的另一半）',
    find: 'export function classifyEmotion(appraisal = {}) {',
    replace: 'function classifyEmotion(appraisal = {}) {',
    also: [],
  },
  {
    id: 'G4-04', batch: 4, kind: 'impl', file: 'emotion',
    what: 'appraise 不再调用 classifyEmotion（情绪恒为 joy）',
    find: '  const emotion = classifyEmotion(appraisal)',
    replace: "  const emotion = 'joy'",
  },
  {
    id: 'G4-05', batch: 4, kind: 'impl', file: 'persona',
    what: 'usedWindow：闭区间边界 >= 改成 >（第 30 天不计）',
    find: '    : (t) => t >= opened',
    replace: '    : (t) => t > opened',
  },

  // ══════════════════════════════════════════════════════════
  // v23：攻"登记↔符号三向锁 / 判定器恒值 / 窗口包含全部 / emotion 后门"
  // ══════════════════════════════════════════════════════════
  {
    id: 'H4-01', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 正文提到的符号改成不存在的 classifyMood',
    find: '`classifyEmotion(appraisal) → emotion`',
    replace: '`classifyMood(appraisal) → emotion`',
  },
  {
    id: 'H4-02', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 正文提到的文件改成 emotion2.js',
    find: '`next/core/emotion.js`',
    replace: '`next/core/emotion2.js`',
  },
  {
    id: 'H4-03', batch: 4, kind: 'impl', file: 'emotion',
    what: "classifyEmotion 恒返回 'pride'（两组判定结果相同）",
    find: 'export function classifyEmotion(appraisal = {}) {\n  const congruence',
    replace: "export function classifyEmotion(appraisal = {}) {\n  return 'pride'\n  const congruence",
  },
  {
    id: 'H4-04', batch: 4, kind: 'impl', file: 'persona',
    what: 'usedWindow：不过滤窗口（全部历史都计入已用量）',
    find: '    .filter((r) => inWindow(Number(new Date(r.created_at ?? 0).getTime()) || 0))',
    replace: '    .filter(() => true)',
  },
  {
    id: 'H4-05', batch: 4, kind: 'impl', file: 'emotion',
    what: '把 payload.emotion 后门**加回**（判据应红：传冲突 emotion 时必须被发现）',
    find: '  const emotion = classifyEmotion(appraisal)',
    replace: '  const emotion = payload.emotion ?? classifyEmotion(appraisal)',
  },

  // ══════════════════════════════════════════════════════════
  // v24：攻"后门回归 / A13 符号全集 / 文件归属"
  // ══════════════════════════════════════════════════════════
  {
    id: 'I4-01', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 正文加一个不存在的常量名 AFFECT_HALF_LIFE2',
    find: '`next/core/emotion.js` 提供 `classifyEmotion()`，按',
    replace: '`next/core/emotion.js` 提供 `classifyEmotion()` 与 `AFFECT_HALF_LIFE2`，按',
  },
  {
    id: 'I4-02', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 提到的文件改成存在但符号不在里面的 registry.js',
    find: '`next/core/emotion.js` 提供 `classifyEmotion()`',
    replace: '`next/core/registry.js` 提供 `classifyEmotion()`',
  },
  {
    id: 'I4-03', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 正文符号改名成 classifyEmotionX（与真名只差一个字符）',
    find: '`classifyEmotion(appraisal) → emotion`',
    replace: '`classifyEmotionX(appraisal) → emotion`',
  },

  // ══════════════════════════════════════════════════════════
  // v25：攻"文件-符号归属 / 正文必须点名文件 / 文档反推的脆弱面"
  // ══════════════════════════════════════════════════════════
  {
    id: 'J4-01', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 的文件改成 memory.js（存在但不导出 classifyEmotion）',
    find: '`next/core/emotion.js` 提供 `classifyEmotion()`',
    replace: '`next/core/memory.js` 提供 `classifyEmotion()`',
  },
  {
    id: 'J4-02', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 的文件改成 values.js（存在但不导出 classifyEmotion）',
    find: '`next/core/emotion.js` 提供 `classifyEmotion()`',
    replace: '`next/core/values.js` 提供 `classifyEmotion()`',
  },
  {
    id: 'J4-03', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 删掉文件名、只留符号（前置"必须点名文件"应红）',
    find: '- **实现现状**：`next/core/emotion.js` 提供 `classifyEmotion()`，按',
    replace: '- **实现现状**：提供 `classifyEmotion()`，按',
  },
  {
    id: 'J4-04', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 正文用反引号写一个参数名 `event`（文档反推的脆弱面）',
    find: '- **实现现状**：`next/core/emotion.js` 提供 `classifyEmotion()`，按',
    replace: '- **实现现状**：`next/core/emotion.js` 提供 `classifyEmotion()`（入参 `event`），按',
  },
  {
    id: 'J4-05', batch: 4, kind: 'impl', file: 'amb',
    what: 'A13 提到另一个真实符号 dedupeOrMerge，但文件仍写 emotion.js（跨文件归属）',
    find: '`next/core/emotion.js` 提供 `classifyEmotion()`',
    replace: '`next/core/emotion.js` 提供 `dedupeOrMerge()`',
  },

  // ══════════════════════════════════════════════════════════
  // v26 预备：DRIFT_WINDOW / DRIFT_OVERFLOW（读法常量搬进 core 之后）
  // ══════════════════════════════════════════════════════════
  {
    id: 'K4-01', batch: 4, kind: 'impl', file: 'values',
    what: 'DRIFT_WINDOW.days 30 → 31（窗口长度）',
    find: "export const DRIFT_WINDOW = Object.freeze({ days: 30, interval: 'closed' })",
    replace: "export const DRIFT_WINDOW = Object.freeze({ days: 31, interval: 'closed' })",
  },
  {
    id: 'K4-02', batch: 4, kind: 'impl', file: 'values',
    what: "DRIFT_WINDOW.interval 'closed' → 'open'（行为随常量一起改，自洽）",
    find: "export const DRIFT_WINDOW = Object.freeze({ days: 30, interval: 'closed' })",
    replace: "export const DRIFT_WINDOW = Object.freeze({ days: 30, interval: 'open' })",
  },
  {
    id: 'K4-03', batch: 4, kind: 'impl', file: 'values',
    what: "声明改 'open' 但行为仍按 closed（声明与行为不一致）",
    find: "export const DRIFT_WINDOW = Object.freeze({ days: 30, interval: 'closed' })",
    replace: "export const DRIFT_WINDOW = Object.freeze({ days: 30, interval: 'open' })",
    also: [{
      file: 'persona',
      find: '  const inWindow = interval === \'open\'',
      replace: '  const inWindow = false',
    }],
  },
  {
    id: 'K4-04', batch: 4, kind: 'impl', file: 'persona',
    what: 'usedWindow：days 缺失时的回落写死 60（DRIFT_WINDOW.days 存在但没人用）',
    find: '  const days = Number.isFinite(Number(w.days)) ? Number(w.days) : DRIFT_WINDOW.days',
    replace: '  const days = Number.isFinite(Number(w.days)) ? Number(w.days) : 60',
  },
  {
    id: 'L4-01', batch: 4, kind: 'impl', file: 'persona',
    what: 'applyDrift 忽略 payload.window 注入（写死 DRIFT_WINDOW）',
    find: '  const window = payload.window ?? DRIFT_WINDOW',
    replace: '  const window = DRIFT_WINDOW',
  },
  {
    id: 'L4-02', batch: 4, kind: 'impl', file: 'persona',
    what: 'usedWindow 默认参数写死 {days:30,interval:"closed"} 而不是 DRIFT_WINDOW',
    find: 'export function usedWindow(rows, nowMs, window = DRIFT_WINDOW) {',
    replace: "export function usedWindow(rows, nowMs, window = { days: 30, interval: 'closed' }) {",
  },
  {
    id: 'L4-03', batch: 4, kind: 'impl', file: 'values',
    what: "合法变更：DRIFT_OVERFLOW 改 'reject' 且 planDrift 按声明整单拒绝（**应绿**）",
    find: "export const DRIFT_OVERFLOW = 'truncate_to_remaining'",
    replace: "export const DRIFT_OVERFLOW = 'reject'",
    also: [{
      file: 'persona',
      find: '  const applied = Math.sign(capped) * Math.min(Math.abs(capped), left)',
      replace: "  const applied = DRIFT_OVERFLOW === 'reject'\n    ? (Math.abs(capped) > left ? 0 : capped)\n    : Math.sign(capped) * Math.min(Math.abs(capped), left)",
    }],
  },
  {
    id: 'L4-04', batch: 4, kind: 'impl', file: 'values',
    what: "DRIFT_OVERFLOW 改 'reject' 但 planDrift 仍截断（声明与行为不一致）",
    find: "export const DRIFT_OVERFLOW = 'truncate_to_remaining'",
    replace: "export const DRIFT_OVERFLOW = 'reject'",
  },
  {
    id: 'G4-06', batch: 4, kind: 'impl', file: 'persona',
    what: 'applyDrift：payload.window 缺省回落到写死的 {days:60}（不读声明）',
    find: '  const window = payload.window ?? DRIFT_WINDOW',
    replace: "  const window = payload.window ?? { days: 60, interval: 'closed' }",
  },

  // ══════════════════════════════════════════════════════════
  // 批 5（v28）：§7.2 前缀 / §7.3 预算 / §7.4 组装 / §7.5 自检熔断
  // ══════════════════════════════════════════════════════════
  {
    id: 'D5-01', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'SEGMENT_SPLIT.prefix 混入可变段 task',
    find: "export const SEGMENT_SPLIT = Object.freeze({\n  prefix: Object.freeze(['constitution', 'anchor']),",
    replace: "export const SEGMENT_SPLIT = Object.freeze({\n  prefix: Object.freeze(['constitution', 'anchor', 'task']),",
  },
  {
    id: 'D5-02', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'task 段标成 cached（可变段混进稳定前缀）',
    find: "  Object.freeze({ key: 'task', quota: 300, budget: 300, cached: false, cutPriority: 2 }),",
    replace: "  Object.freeze({ key: 'task', quota: 300, budget: 300, cached: true, cutPriority: 2 }),",
  },
  {
    id: 'D5-03', batch: 5, kind: 'impl', file: 'dlcm',
    what: '估算器量纲改成 4 字符 ≈ 1 token（与 ESTIMATOR 声明不符）',
    find: "  return String(text ?? '').length",
    replace: "  return Math.ceil(String(text ?? '').length / 4)",
  },
  {
    id: 'D5-04', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'PREFIX_SEGMENTS 反过来取非缓存段',
    find: 'export const PREFIX_SEGMENTS = Object.freeze(BUDGET_SEGMENTS.filter((s) => s.cached).map((s) => s.key))',
    replace: 'export const PREFIX_SEGMENTS = Object.freeze(BUDGET_SEGMENTS.filter((s) => !s.cached).map((s) => s.key))',
  },
  {
    id: 'D5-05', batch: 5, kind: 'impl', file: 'assembly',
    what: 'applyCuts：按相关性排序而非 CUT 优先级（P5 可能先于 P3 被裁）',
    find: '  const order = [...list].sort((a, b) => (b.cutPriority - a.cutPriority) || (relOf(a) - relOf(b)))',
    replace: '  const order = [...list].sort((a, b) => relOf(a) - relOf(b))',
  },
  {
    id: 'D5-06', batch: 5, kind: 'impl', file: 'assembly',
    what: 'applyCuts：P1 也允许被裁（<=1 改成 <=0）',
    find: '    if (item.cutPriority <= 1) continue',
    replace: '    if (item.cutPriority <= 0) continue',
  },
  {
    id: 'D5-07', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'refs 相关性分母少 1（分数可达 1，破坏严格递减/小于 1）',
    find: "score: Number((((order.length - i) / (order.length + 1))).toFixed(6)),",
    replace: "score: Number((((order.length - i) / (order.length))).toFixed(6)),",
  },
  {
    id: 'D5-08', batch: 5, kind: 'impl', file: 'assembly',
    what: 'SELF_CHECKS 少一项（删 outbox_no_dead）',
    find: "  Object.freeze({ no: 10, key: 'outbox_no_dead', name: '事件 outbox 无死信', criterion: 'dead = 0', level: 'fail' }),\n",
    replace: '',
  },
  {
    id: 'D5-09', batch: 5, kind: 'impl', file: 'assembly',
    what: "自检等级翻转：no_bom 的 'fail' 改成 'warn'",
    find: "Object.freeze({ no: 9, key: 'no_bom', name: '编码无 BOM', criterion: '首字节无 EF BB BF', level: 'fail' })",
    replace: "Object.freeze({ no: 9, key: 'no_bom', name: '编码无 BOM', criterion: '首字节无 EF BB BF', level: 'warn' })",
  },
  {
    id: 'D5-10', batch: 5, kind: 'impl', file: "assembly",
    what: "自检出现 fail 时记 2 次失败（违反 P-2 整次=1 次）",
    find: "    if (failHit) breaker.recordFailure()",
    replace: "    if (failHit) { breaker.recordFailure(); breaker.recordFailure() }",
  },
  {
    id: 'D5-10b', batch: 5, kind: 'impl', file: "assembly",
    what: "warn-only 也清零（违反 P-2 中性语义）",
    find: "    else if (!warnOnly && typeof breaker.recordSuccess === 'function') breaker.recordSuccess()",
    replace: "    else if (typeof breaker.recordSuccess === 'function') breaker.recordSuccess()",
  },
  {
    id: 'D5-11', batch: 5, kind: 'impl', file: 'dlcm',
    what: '熔断期仍写快照（breakerOpen 恒 false）',
    find: '  const breakerOpen = typeof payload.breaker?.isOpen === \'function\' ? payload.breaker.isOpen() : payload.breakerOpen === true',
    replace: '  const breakerOpen = false',
  },
  {
    id: 'D5-12', batch: 5, kind: 'impl', file: 'diag',
    what: 'route-diag 自带第二份 SELF_CHECKS（深拷贝：内容相同、引用不同）',
    find: "import { SELF_CHECKS, runSelfCheck, diagBoot } from './assembly.js'",
    replace: "import { SELF_CHECKS as ASSEMBLY_CHECKS, runSelfCheck, diagBoot } from './assembly.js'",
    also: [{
      file: 'diag',
      find: 'export { SELF_CHECKS, runSelfCheck }',
      replace: 'export const SELF_CHECKS = Object.freeze(ASSEMBLY_CHECKS.map((c) => ({ ...c })))\nexport { runSelfCheck }',
    }],
  },
  {
    id: 'D5-13', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'body_hash 用前缀正文而不是最终正文',
    find: "prefixHash, tailHash, fullHash(text), finalUsed, budget.total, budget.grandTotal, text, at,",
    replace: "prefixHash, tailHash, fullHash(prefixText), finalUsed, budget.total, budget.grandTotal, text, at,",
  },
  {
    id: 'M5-02', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'dlcm 返回的 body_hash 用前缀正文（与快照/正文不一致）',
    find: '    body_hash: fullHash(text),',
    replace: '    body_hash: fullHash(prefixText),',
  },
  {
    id: 'L5-01', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'payload.topK 覆写被忽略（写死 5）——A-23 依赖的能力',
    find: '  const topK = clampInt(payload.topK ?? paramTopK ?? 5)',
    replace: '  const topK = clampInt(paramTopK ?? 5)',
  },
  {
    id: 'O5-01', batch: 5, kind: 'impl', file: 'assembly',
    what: '不再导出 assembleForTurn（合法缩减包装层，**应绿**：P-11e 的 else 分支）',
    find: 'export function assembleForTurn(base, payload = {}) {',
    replace: 'function assembleForTurnRemoved(base, payload = {}) {',
  },
  {
    id: 'D5-14', batch: 5, kind: 'impl', file: 'dlcm',    what: 'persona_ver 恒写 0',
    find: '    const personaVer = Number(personaRow?.version ?? payload.personaVer ?? 0)',
    replace: '    const personaVer = 0',
  },
  {
    id: 'D5-15', batch: 5, kind: 'impl', file: 'dlcm',
    what: '不写 context_snapshot_items（快照无明细）',
    find: '          db.prepare(`INSERT INTO context_snapshot_items (snapshot_id, layer, ref_id, chars, cut_priority)',
    replace: '          if (false) db.prepare(`INSERT INTO context_snapshot_items (snapshot_id, layer, ref_id, chars, cut_priority)',
  },
  {
    id: 'D5-16', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'injected 只看 rank（不看正文里是否真的包含）',
    find: '    r.injected = Number(r.rank) < topK && r.text.length > 0 && text.includes(r.text)',
    replace: '    r.injected = Number(r.rank) < topK',
  },

  // ══════════════════════════════════════════════════════════
  // v29：攻"扫描式"判据本身（前缀/尾部别名全集）
  // ══════════════════════════════════════════════════════════
  {
    id: 'E5-01', batch: 5, kind: 'impl', file: 'dlcm',
    what: '新增假别名 PREFIX_ALIAS_FAKE = [constitution]（与 cached:true 不同构）',
    find: 'export const PREFIX_SEGMENTS = Object.freeze(BUDGET_SEGMENTS.filter((s) => s.cached).map((s) => s.key))',
    replace: 'export const PREFIX_SEGMENTS = Object.freeze(BUDGET_SEGMENTS.filter((s) => s.cached).map((s) => s.key))\nexport const PREFIX_ALIAS_FAKE = Object.freeze([\'constitution\'])',
  },
  {
    id: 'E5-02', batch: 5, kind: 'impl', file: 'dlcm',
    what: '新增尾部别名混入前缀段 constitution（跨池）',
    find: 'export const TAIL_SEGMENTS = Object.freeze(BUDGET_SEGMENTS.filter((s) => !s.cached).map((s) => s.key))',
    replace: 'export const TAIL_SEGMENTS = Object.freeze(BUDGET_SEGMENTS.filter((s) => !s.cached).map((s) => s.key))\nexport const TAIL_ALIAS_FAKE = Object.freeze([\'constitution\'])',
  },
  {
    id: 'E5-03', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'BUDGET_SEGMENTS 上挂的 prefix 属性改坏（只留 constitution）',
    find: "  prefix: ['constitution', 'anchor'],",
    replace: "  prefix: ['constitution'],",
  },
  {
    id: 'E5-04', batch: 5, kind: 'impl', file: 'dlcm',
    what: '整份删掉 SEGMENT_SPLIT（别名可选，**应绿**：不许假红）',
    find: "export const SEGMENT_SPLIT = Object.freeze({\n  prefix: Object.freeze(['constitution', 'anchor']),\n  tail: Object.freeze(['stateCard', 'memory', 'task', 'overview', 'prefs']),\n})\n",
    replace: '',
  },
  {
    id: 'E5-05', batch: 5, kind: 'impl', file: 'dlcm',
    what: '整份删掉 TAIL_BLOCKS（别名可选，**应绿**：不许假红）',
    find: "export const TAIL_BLOCKS = Object.freeze([\n  Object.freeze({ key: 'stateCard', docName: '状态卡', budget: 250 }),\n  Object.freeze({ key: 'memory', docName: '记忆包', budget: 400 }),\n  Object.freeze({ key: 'task', docName: '任务', budget: 300 }),\n  Object.freeze({ key: 'overview', docName: '概览', budget: 200 }),\n  Object.freeze({ key: 'prefs', docName: '动态偏好', budget: 180 }),\n])\n",
    replace: '',
  },
  {
    id: 'M5-01', batch: 5, kind: 'impl', file: 'assembly',
    what: 'assembly 自算第二份（16 位截断）body_hash，不透传 dlcm 的全量值',
    find: "    body_hash: base?.body_hash ?? base?.hash ?? hashOf(base?.text ?? ''),",
    replace: "    body_hash: hashOf(base?.text ?? ''),",
  },

  // ══════════════════════════════════════════════════════════
  // 批 6（v31）：§9 接口 / §10 安全 / §11 参数 / §12 一致性
  // ══════════════════════════════════════════════════════════
  {
    id: 'Q6-01', batch: 6, kind: 'impl', file: 'api',
    what: '软配额不再只挡自动写入（isAuto 恒 true）',
    find: "        const isAuto = QUOTA_SCOPE.auto.includes(src) || meta.actor === 'system'",
    replace: '        const isAuto = true',
  },
  {
    id: 'Q6-02', batch: 6, kind: 'impl', file: 'api',
    what: '配额计数键写死（不用逻辑时间）',
    find: '        const day = String(meta.timestamp ?? nowOf(ctx)).slice(0, 10)   // 计数键用逻辑时间',
    replace: "        const day = '1970-01-01'",
  },
  {
    id: 'S6-01', batch: 6, kind: 'impl', file: 'security',
    what: 'CSRF 判定去掉"带 Origin"一支',
    find: '  const csrfRequired = SIDE_EFFECT_METHODS.includes(method) && (isBrowser || profile.authRequired || Boolean(token))',
    replace: '  const csrfRequired = SIDE_EFFECT_METHODS.includes(method) && (profile.authRequired || Boolean(token))',
  },
  {
    id: 'S6-02', batch: 6, kind: 'impl', file: 'security',
    what: '原因码合并（SCOPE_FORBIDDEN 冒充 PRIVACY_DENIED）',
    find: "return { ok: false, decided: true, code: 'POLICY_DENIED', reason: 'SCOPE_FORBIDDEN', guards }",
    replace: "return { ok: false, decided: true, code: 'POLICY_DENIED', reason: 'PRIVACY_DENIED', guards }",
  },
  {
    id: 'S6-03', batch: 6, kind: 'impl', file: "memory",
    what: "删除 raw 步漏清 quote（原文片段残留）",
    find: "content = ?, detail = NULL, quote = NULL WHERE id = ?",
    replace: "content = ?, detail = NULL, quote = quote WHERE id = ?",
  },
  {
    id: 'S6-04', batch: 6, kind: 'impl', file: 'security',
    what: '删除步骤表不标 summary=done',
    find: "      steps[step] = 'done'",
    replace: "      if (step !== 'summary') steps[step] = 'done'",
  },
  {
    id: 'S6-05', batch: 6, kind: 'impl', file: 'security',
    what: '删除 fts 步改用 MATCH 而不是按 memory_id 删',
    find: "    ['memory_fts', 'memory_id = ?'],",
    replace: "    [['memory_fts', 'memory_text MATCH ?'],]",
  },
  {
    id: 'P6-01', batch: 6, kind: 'impl', file: 'params',
    what: '整数校验放宽成 > 0（5.000000001 混过去）',
    find: "    if (!Number.isInteger(Number(v))) throw new Error(`${full} 必须是整数：${v}`)",
    replace: "    if (!(Number(v) > 0)) throw new Error(`${full} 必须是整数：${v}`)",
  },
  {
    id: 'P6-02', batch: 6, kind: 'impl', file: 'params',
    what: '跨字段方向写反（normal 与 fuzzy 重叠也放行）',
    find: '  if (Number.isFinite(nt) && Number.isFinite(ft) && nt <= ft) {',
    replace: '  if (Number.isFinite(nt) && Number.isFinite(ft) && nt >= ft) {',
  },
  {
    id: 'P6-03', batch: 6, kind: 'impl', file: 'params',
    what: 'rollbackParam 不回写 history（回滚不留痕）',
    find: '  history.push({\n    key, before: beforeRollback, after: clone(state.values[key]),',
    replace: '  if (false) history.push({\n    key, before: beforeRollback, after: clone(state.values[key]),',
  },
  {
    id: 'R6-01', batch: 6, kind: 'impl', file: 'retrieval',
    what: 'applyPrecision 的 fuzzy 判定改用返回对象（inner 不含 memory 字段）',
    find: '    if (!srcItem || !isFuzzySrc(srcItem)) return x',
    replace: '    if (!isFuzzySrc(x)) return x',
  },

  // ══════════════════════════════════════════════════════════
  // v32：metaOf 三候选 / 配额计数口径 / tierOf 慢支 / 步骤表口径
  // ══════════════════════════════════════════════════════════
  {
    id: 'T6-01', batch: 6, kind: 'impl', file: 'api',
    what: 'metaOf 少一个候选（删 pos[index]）',
    find: '  const cands = [a.pos[index], a.pos[0], a.pos[a.pos.length - 1]]',
    replace: '  const cands = [a.pos[0], a.pos[a.pos.length - 1]]',
  },
  {
    id: 'T6-02', batch: 6, kind: 'impl', file: 'api',
    what: 'metaOf 少一个候选（删 pos[0]）',
    find: '  const cands = [a.pos[index], a.pos[0], a.pos[a.pos.length - 1]]',
    replace: '  const cands = [a.pos[index], a.pos[a.pos.length - 1]]',
  },
  {
    id: 'T6-03', batch: 6, kind: 'impl', file: 'api',
    what: 'metaOf 少一个候选（删 pos[last]）',
    find: '  const cands = [a.pos[index], a.pos[0], a.pos[a.pos.length - 1]]',
    replace: '  const cands = [a.pos[index], a.pos[0]]',
  },
  {
    id: 'U6-01', batch: 6, kind: 'impl', file: 'api',
    what: '配额计数口径改成"只数自动类"（显式写入不计数）',
    find: "  counting: 'all_writes',",
    replace: "  counting: 'auto_only',",
  },
  {
    id: 'U6-02', batch: 6, kind: 'impl', file: 'api',
    what: 'isAuto 去掉 "actor === system" 一支',
    find: "        const isAuto = QUOTA_SCOPE.auto.includes(src) || meta.actor === 'system'",
    replace: '        const isAuto = QUOTA_SCOPE.auto.includes(src)',
  },
  {
    id: 'U6-03', batch: 6, kind: 'impl', file: 'recall',
    what: 'tierOf 快支的 normal 阈值 >= 改成 >（等号点）',
    find: "      if (v >= nt) return 'normal_tier'",
    replace: "      if (v > nt) return 'normal_tier'",
  },
  {
    id: 'U6-04', batch: 6, kind: 'impl', file: 'recall',
    what: 'tierOf 慢支（camel-only）的 normal 阈值 >= 改成 >',
    find: '  if (v >= Number(d.normalThreshold)) return TIER.NORMAL',
    replace: '  if (v > Number(d.normalThreshold)) return TIER.NORMAL',
  },
  {
    id: 'U6-05', batch: 6, kind: 'impl', file: 'security',
    what: '删除步骤表：summary 标 pending（数据已清，回执骗人）',
    find: "      steps[step] = 'done'",
    replace: "      steps[step] = step === 'summary' ? 'pending' : 'done'",
  },
  {
    id: 'V6-01', batch: 6, kind: 'impl', file: "memory",
    what: "raw 步记 done 但没清正文（状态与事实不符）",
    find: "db.prepare('UPDATE memories SET content = ?, detail = NULL, quote = NULL WHERE id = ?')",
    replace: "db.prepare('UPDATE memories SET content = content, detail = NULL, quote = NULL WHERE id = ?')",
  },
  {
    id: 'V6-02', batch: 6, kind: 'impl', file: "memory",
    what: "summary 步记 done 但没清 gist",
    find: "db.prepare('UPDATE memories SET gist = ? WHERE id = ?')",
    replace: "db.prepare('UPDATE memories SET gist = gist WHERE id = ?')",
  },
  {
    id: 'V6-03', batch: 6, kind: 'impl', file: 'security',
    what: '中断时 resumeSteps 谎报全部步骤已完成（续跑会跳过清理）',
    find: "      err.resumeSteps = Object.keys(steps).filter((k) => steps[k] === 'done')",
    replace: "      err.resumeSteps = [...DELETION_STEPS]",
  },

  // ══════════════════════════════════════════════════════════
  // 批 7（v36）：§5.8.6 回放与 §12.2 三指标
  // ══════════════════════════════════════════════════════════
  {
    id: 'E7-01', batch: 7, kind: 'impl', file: 'eval',
    what: 'created_at > T 的记忆仍算存在（违反 §5.8.2 第 4 条）',
    find: "  if (created > T) {\n    // §5.8.2 第 4 条",
    replace: '  if (false) {\n    // §5.8.2 第 4 条',
  },
  {
    id: 'E7-02', batch: 7, kind: 'impl', file: 'eval',
    what: '同刻事件不按 seq 升序（改成降序）',
    find: '      return Number(a.seq ?? 0) - Number(b.seq ?? 0)',
    replace: '      return Number(b.seq ?? 0) - Number(a.seq ?? 0)',
  },
  {
    id: 'E7-03', batch: 7, kind: 'impl', file: 'eval',
    what: '事件排序忽略时间（跨时刻按 seq 乱序）',
    find: '      if (ta !== tb) return ta - tb',
    replace: '      if (false) return ta - tb',
  },
  {
    id: 'E7-04', batch: 7, kind: 'impl', file: 'eval',
    what: 'lifecycleFilterLoss 方向反转（L1 减 L0）',
    find: '  const lost = Math.max(0, l0Hits - l1Hits)',
    replace: '  const lost = Math.max(0, l1Hits - l0Hits)',
  },
  {
    id: 'E7-05', batch: 7, kind: 'impl', file: 'eval',
    what: 'recallAtK 分母改成返回条数（不是金标条数）',
    find: '  return { numerator: hits, denominator: want.size, value: want.size > 0 ? hits / want.size : 0,',
    replace: '  return { numerator: hits, denominator: topK.length, value: topK.length > 0 ? hits / topK.length : 0,',
  },
  {
    id: 'E7-06', batch: 7, kind: 'impl', file: 'eval',
    what: '空题集返回 0 而不是 null（比值未定义被冒充成 0）',
    find: '    return { numerator: 0, denominator: 0, value: null, hits: 0, expected: 0, k: Number(actual) }',
    replace: '    return { numerator: 0, denominator: 0, value: 0, hits: 0, expected: 0, k: Number(actual) }',
  },

  // ══════════════════════════════════════════════════════════
  // 批 8（v40）：§7.6 压缩协同 与 §12.2 其余指标
  // ══════════════════════════════════════════════════════════
  {
    id: 'C8-01', batch: 8, kind: 'impl', file: 'compaction',
    what: '80% 水位改成异步（§7.6 表明确 80 同步）',
    find: "Object.freeze({ key: 'force', pct: 80, sync: true, action: '强制压缩' }),",
    replace: "Object.freeze({ key: 'force', pct: 80, sync: false, action: '强制压缩' }),",
  },
  {
    id: 'C8-02', batch: 8, kind: 'impl', file: 'compaction',
    what: '二次压缩层数上限 2 → 3',
    find: '  maxLayers: 2,              // 二次压缩最多 2 层',
    replace: '  maxLayers: 3,              // 二次压缩最多 2 层',
  },
  {
    id: 'M8-01', batch: 8, kind: 'impl', file: 'metrics',
    what: 'decay_robustness 三子指标被换成一个 accuracy',
    find: "subMetrics: Object.freeze(['answer_accuracy', 'uncertainty_calibration', 'unsupported_assertion_rate']) }),",
    replace: "subMetrics: Object.freeze(['answer_accuracy']) }),",
  },
  {
    id: 'M8-02', batch: 8, kind: 'impl', file: 'metrics',
    what: 'archive_p95 目标 20 → 200（性能预算放松 10 倍）',
    find: "  'archive_p95_ms': Object.freeze({ target: 20, dir: 'lte', unit: 'ms' }),",
    replace: "  'archive_p95_ms': Object.freeze({ target: 200, dir: 'lte', unit: 'ms' }),",
  },
  {
    id: 'C8-03', batch: 8, kind: 'impl', file: 'compaction',
    what: '四步顺序对调（slim ↔ summarize）',
    find: "  Object.freeze({ no: 2, key: 'slim', name: '瘦身' }),",
    replace: "  Object.freeze({ no: 2, key: 'summarize', name: '瘦身' }),",
    also: [{
      file: 'compaction',
      find: "  Object.freeze({ no: 3, key: 'summarize', name: '摘要' }),",
      replace: "  Object.freeze({ no: 3, key: 'slim', name: '摘要' }),",
    }],
  },
  {
    id: 'C8-04', batch: 8, kind: 'impl', file: 'compaction',
    what: '第 3 层不再改走日叙事重建（一律 compact）',
    find: "  return { action: 'daily_narrative_rebuild', layer: n }",
    replace: "  return { action: 'compact', layer: n }",
  },
  {
    id: 'C8-07', batch: 8, kind: 'impl', file: 'compaction',
    what: 'capQuotes 去掉硬上限（调用方传 10 就给 10）——"逃生舱"形态',
    find: '  const cap = Math.min(Number(max) || COMPACTION_LIMITS.quoteKeepMax, COMPACTION_LIMITS.quoteKeepMax)',
    replace: '  const cap = Number(max) || COMPACTION_LIMITS.quoteKeepMax',
  },
  {
    id: 'M8-03', batch: 8, kind: 'impl', file: 'metrics',
    what: 'privacy_leak_count 零容忍放宽（c===0 → c<=1）',
    find: '  return { value: c, unit: \'count\', zeroTolerance: true, pass: c === 0,',
    replace: '  return { value: c, unit: \'count\', zeroTolerance: true, pass: c <= 1,',
  },
  {
    id: 'M8-04', batch: 8, kind: 'impl', file: 'metrics',
    what: 'p95 换成均值（分位数口径失效）',
    find: '  return xs[Math.min(rank - 1, xs.length - 1)]',
    replace: '  return xs.reduce((a, b) => a + b, 0) / xs.length',
  },
  {
    id: 'C8-08', batch: 8, kind: 'impl', file: 'compaction',
    what: '证据外置失效（in_context: false → true，素材又进上下文）',
    find: '      in_context: false,   // 素材本身**不进上下文**',
    replace: '      in_context: true,   // 素材本身**不进上下文**',
  },
  {
    id: 'C8-09', batch: 8, kind: 'impl', file: 'compaction',
    what: '宿主降级时仍给出四步（删掉 plan.steps = []）',
    find: '    plan.steps = []\n',
    replace: '',
  },
  {
    id: 'M8-05', batch: 8, kind: 'impl', file: 'metrics',
    what: 'measureSteps 的 pass 只看总时长（忽略逐步 violations）',
    find: '    pass: violations.length === 0 && totalPass === true,',
    replace: '    pass: totalPass === true,',
  },
  {
    id: 'E8-01a', batch: 7, kind: 'impl', file: 'eval',
    what: 'questions 形态的分流条件失效（落回数组分支）',
    find: "typeof expected[0] === 'object' && expected[0] !== null",
    replace: 'false',
  },
  {
    id: 'E8-01b', batch: 7, kind: 'impl', file: 'eval',
    what: '（等价）空题集早退支被删——数组分支同样返回 null',
    find: "  if (Array.isArray(expected) && expected.length === 0 && typeof actual === 'number') {\n    const r = recallAtKQuestions([], actual)\n    return { numerator: 0, denominator: 0, value: null, hits: 0, expected: 0, k: Number(actual) }\n  }\n",
    replace: '',
  },
  {
    id: 'L9-01', batch: 9, kind: 'impl', file: 'schema',
    what: "locks.kind 的 DDL CHECK 被删（五枚举退化成裸列）",
    find: "    CHECK (kind IN ('HARD', 'ANCHOR', 'clamp', 'ratchet', 'freeze')),",
    replace: "    CHECK (kind IN ('HARD', 'ANCHOR', 'clamp', 'ratchet')),",
  },
  {
    id: 'L9-04', batch: 9, kind: 'impl', file: 'locks',
    what: 'changeConstitution 去掉"只能人工"检查',
    find: "  if (!HUMAN_ACTORS.includes(actor)) return deny('NOT_HUMAN')          // 只能人工",
    replace: "  if (false) return deny('NOT_HUMAN')",
  },
  {
    id: 'L9-05', batch: 9, kind: 'impl', file: 'locks',
    what: 'changeConstitution 去掉令牌校验',
    find: "  if (typeof verifyToken !== 'function') return deny('VERIFY_TOKEN_MISSING')",
    replace: "  if (false) return deny('VERIFY_TOKEN_MISSING')",
  },
  {
    id: 'G9-01', batch: 9, kind: 'impl', file: 'cog',
    what: 'addBelief 状态恒 supported（无证据也当有证据）',
    find: "  const status = evidence.length > 0 ? 'supported' : 'hypothesis'",
    replace: "  const status = 'supported'",
  },
  {
    id: 'G9-02', batch: 9, kind: 'impl', file: 'cog',
    what: 'renderBelief 永不带"我猜"（无证据信念冒充事实）',
    find: '  return hypo ? `我猜：${text}` : text',
    replace: '  return text',
  },
  {
    id: 'G9-03', batch: 9, kind: 'impl', file: 'cog',
    what: 'createPlan 去掉"同 scope 只允许一个 active"',
    find: '  if (active.length > 0) {',
    replace: '  if (false) {',
  },

  {
    id: 'L9-06', batch: 9, kind: 'impl', file: 'locks',
    what: 'clamp 锁失效（越界值原样放行）',
    find: '    const v = Math.min(hi, Math.max(lo, requested))',
    replace: '    const v = requested',
  },
  {
    id: 'L9-07', batch: 9, kind: 'impl', file: 'locks',
    what: 'ratchet 双向放行（反向请求不再拒）',
    find: "    if (direction === 'up' && requested < current) return { ok: false, value: current, reason: 'ratchet_reverse_up' }\n    if (direction === 'down' && requested > current) return { ok: false, value: current, reason: 'ratchet_reverse_down' }\n",
    replace: '',
  },
  {
    id: 'L9-08', batch: 9, kind: 'impl', file: 'learn',
    what: "退化判据 '> 5pp' 改成 '>= 5pp'",
    find: 'triggered: dropPp > 5 }',
    replace: 'triggered: dropPp >= 5 }',
  },
  {
    id: 'L9-11', batch: 9, kind: 'impl', file: 'learn',
    what: "taboo 判据 '>= 1' 改成 '> 1'（恰好 +1 漏判）",
    find: 'triggered: tabooInc >= 1 }',
    replace: 'triggered: tabooInc > 1 }',
  },
  {
    id: 'L9-09', batch: 9, kind: 'impl', file: 'learn',
    what: '观察期 7 天边界失效（第 8 天仍可回滚）',
    find: 'if (days > 7)',
    replace: 'if (days > 70)',
  },
  {
    id: 'L9-10', batch: 9, kind: 'impl', file: 'learn',
    what: '技能固化门槛 3 次 → 1 次',
    find: "  if (n < 3) return { solidified: false, skillId: null, count: n, need: 3 }",
    replace: "  if (n < 1) return { solidified: false, skillId: null, count: n, need: 3 }",
  },

  {
    id: 'C8-10', batch: 8, kind: 'impl', file: 'compaction',
    what: 'waterLevelOf 的比率上界 r<=2 改成 r<=1（160% 用量不再强制压缩）',
    find: '  const pct = r <= 2 ? r * 100 : r',
    replace: '  const pct = r <= 1 ? r * 100 : r',
  },

  {
    id: 'I6-01', batch: 2, kind: 'impl', file: 'retrieval',
    what: '模糊阈值硬编码 0.1（不读 memory.decay.fuzzyThreshold）',
    find: "    return /fuzzy/i.test(String(x?.tier ?? x?.precision ?? '')) || strength < fuzzyThreshold()",
    replace: "    return /fuzzy/i.test(String(x?.tier ?? x?.precision ?? '')) || strength < 0.1",
  },

  {
    id: 'L9-03', batch: 9, kind: 'impl', file: 'locks',
    what: 'runGates 缺注入时不再拒绝（走内置兜底）',
    find: "  if (!opts || opts.gates === undefined) {",
    replace: "  if (false) {",
  },

  {
    id: 'D52-01', batch: 1, kind: 'doc', file: 'doc',
    what: '文档 §16 的 P1-10 被改成带了前缀 V322-（规则 D 应红：两条同时）',
    find: '| P1-10 | 状态事件 |',
    replace: '| V322-P1-10 | 状态事件 |',
    retired: 'v3.2.7 R4 已把 §16.4 的裸编号补成 V322- 前缀，本靶的 find 串不再存在；'
           + '该缺陷已由 batch8-compaction 的 B22-02 正向断言守住（再出现裸编号即红）',
  },
  {
    id: 'D52-02', batch: 1, kind: 'impl', file: 'pending',
    what: '文档自相矛盾登记与实测不一致（§12.6:3≠7 → 3≠8）',
    find: '§12.6:3≠7',
    replace: '§12.6:3≠8',
  },
  {
    id: 'D52-03', batch: 6, kind: 'impl', file: 'decay',
    what: 'G-05 热路径显著门阈值写死 0.45（不再读 memory.gate.threshold 参数）',
    // v109 迁移（原 file: 'api'，find 串 `  if (!passesGateSafe(salStrength)) {`）：
    //   ① 标量换成五要素对象 `salInputs`（第八轮 A 组缺陷③）⇒ 旧 find 串不复存在，v108 记 invalid。
    //   ② **但 api.js 侧的阈值不在热路径上生效**：`passesGateSafe(m, threshold)` 只在 threshold 非有限数时
    //      才去查参数（api.js:247-248），真正读参数的是 decay.passesGate 内部（decay.js:200）。
    //      实测：把 api.js 改成 `passesGateSafe(salInputs, 0.45)` 后批 6 仍 **1154/0 全绿**（survived）——
    //      api.js 那个入参是死参数，所以"写死 0.45"只有落在 decay 的单源读取点才是真变异。
    //   ③ 故靶点迁到 decay.js 的**唯一**读取点，仍是单点改写，原意（阈值不再来自参数）不变。
    find: "  const { threshold } = getParam('memory.gate')",
    replace: '  const threshold = 0.45',
  },

  {
    id: 'S52-02', batch: 9, kind: 'impl', file: 'api',
    what: 'self.commit 版本写死 1（第二次提交版本不增）',
    find: '      const version = Number(prev) + 1',
    replace: '      const version = 1',
  },

  {
    id: 'S52-01c', batch: 9, kind: 'impl', file: 'persona',
    what: '只删 applyDrift 内层锁（若绿 ⇒ 判据只走非特质维，内层未被检验）',
    find: '  if (locked.ok === false) return { ok: false, applied: 0, reason: locked.reason, lock: lockKind }',
    replace: '        if (false) return { ok: false, applied: 0, reason: locked.reason, lock: lockKind }',
  },

  {
    id: 'V55-01', batch: 6, kind: 'impl', file: 'api',
    what: 'memory.consolidate 恒返回 0/0/0（processed 不随 candidates 变）',
    find: '        processed: accepted.length,',
    replace: '        processed: 0,',
  },
  {
    id: 'V55-02', batch: 6, kind: 'impl', file: 'api',
    what: 'memory.correct 不再校验可巩固状态（不可巩固状态也能取代）',
    find: '      assertConsolidatableEpistemic(prevStatus)',
    replace: '      if (false) assertConsolidatableEpistemic(prevStatus)',
  },
  {
    id: 'V55-03', batch: 6, kind: 'impl', file: 'api',
    what: 'dlcm.rebuild 出参删掉 evalParams（与 extraOutput 声明不一致）',
    find: '        evalParams: evalParamsNow(),',
    replace: '        evalParamsLet: evalParamsNow(),',
  },

  {
    id: 'V59-01', batch: 1, kind: 'impl', file: 'channels',
    what: '加一条从不使用的具名 import（死 import 哨兵应红）',
    find: "import { CHANNEL_WEIGHTS } from './recall.js'",
    replace: "import { CHANNEL_WEIGHTS } from './recall.js'\nimport { SEGMENT_KEYS } from './dlcm.js'",
  },
  {
    id: 'V59-02', batch: 1, kind: 'impl', file: 'decay',
    what: '加一个无注释的静默 catch（静默 catch 哨兵应红）',
    find: "import { getParam } from './params.js'",
    replace: "import { getParam } from './params.js'\ntry { void getParam } catch {}",
  },

  {
    id: 'V59-03', batch: 6, kind: 'impl', file: 'api',
    what: 'recordDecision 的 basedOn 指向不存在的变量（决策不落库）',
    find: "          basedOn: Array.from(turn.basedOn ?? turn.evidence ?? ['turn']),",
    replace: "          basedOn: Array.from(payloadXYZ.basedOn ?? payloadXYZ.evidence ?? ['turn']),",
  },
  {
    id: 'V59-04', batch: 6, kind: 'impl', file: 'api',
    what: 'recall 用 slice 顶替 rank（不准入、不重排）',
    find: '      const ranked = rank(cands, { topK: Number(k), mmrLambda: opts.mmrLambda, finalMin: opts.finalMin })',
    replace: '      const ranked = cands.slice(0, Number(k)).map((c) => ({ id: c.id, injected: true }))',
  },
  {
    id: 'V59-05', batch: 6, kind: 'impl', file: 'api',
    what: 'hits 不再带 final 字段（声明 extraOutput 空挂）',
    find: '          final: x.final,',
    replace: '',
  },

  {
    id: 'V59-06', batch: 6, kind: 'impl', file: 'api',
    what: 'hits 恒为空数组（空集让断言看起来通过）',
    find: '      const hits = ranked.filter((x) => x.injected !== false).map((x) => {',
    replace: '      const hits = [].map((x) => {',
  },

  {
    id: 'V60-01', batch: 6, kind: 'impl', file: 'security',
    what: 'receiptOf 删掉 pending_backup_expiry 分支（有备份保留期仍报 completed）',
    find: "  if (p.backupRetentionActive === true) return 'pending_backup_expiry'\n",
    replace: '',
  },
  {
    id: 'V60-02', batch: 6, kind: 'impl', file: 'security',
    what: 'failed 与 partially_completed 对调（关键步骤失败报错态）',
    find: "  if (keyFailed) return 'failed'\n  if (pending.length > 0 || failed.length > 0) return 'partially_completed'",
    replace: "  if (keyFailed) return 'partially_completed'\n  if (pending.length > 0 || failed.length > 0) return 'failed'",
  },
  {
    id: 'V60-03', batch: 6, kind: 'impl', file: 'security',
    what: '全清时也报 partially_completed（末行 return 改掉）',
    find: "  return 'completed'\n}",
    replace: "  return 'partially_completed'\n}",
  },

  {
    id: 'V60-04', batch: 6, kind: 'impl', file: 'security',
    what: 'runDeletion 返回恒 completed（四态回执退化成单态）',
    find: '  return { jobId, status, steps, finished_at: finishedAt, cleared }',
    replace: "  return { jobId, status: 'completed', steps, finished_at: finishedAt, cleared }",
  },

  {
    id: 'V62-01', batch: 6, kind: 'impl', file: 'security',
    what: '中断路径落库的 status 不在四态内（写成 pending）',
    find: "        .run(jobId, targetId, String(payload.reason ?? ''), interruptedStatus, JSON.stringify(steps), at)",
    replace: "        .run(jobId, targetId, String(payload.reason ?? ''), 'pending', JSON.stringify(steps), at)",
  },
  {
    id: 'V62-02', batch: 6, kind: 'impl', file: 'security',
    what: '中断回执写死 completed',
    find: "      const interruptedStatus = receiptOf({",
    replace: "      const interruptedStatus = (() => 'completed')({",
  },
  {
    id: 'V62-03', batch: 6, kind: 'impl', file: 'security',
    what: 'receiptOf 忽略 critical（关键失败不再报 failed）',
    find: "  const keyFailed = p.critical === true && failed.length > 0",
    replace: "  const keyFailed = false && failed.length > 0",
  },
  {
    id: 'V62-04', batch: 6, kind: 'impl', file: 'security',
    what: 'err.receiptStatus 与落库值不一致（报 completed 但库里是 interrupted）',
    find: "      err.receiptStatus = interruptedStatus",
    replace: "      err.receiptStatus = 'completed'",
  },


  {
    id: 'V64-05', batch: 1, kind: 'impl', file: 'events',
    what: "append-only 表被 UPDATE（用反引号模板，与既有写法一致）",
    find: "export function recordEvent(db, { memoryId, kind, at, seq, payload = null }) {",
    replace: "export function recordEvent(db, { memoryId, kind, at, seq, payload = null }) {\n  db.prepare(`UPDATE audit_logs SET action = ? WHERE at = ?`).run('probe', '2026-06-01T00:00:00Z')",
  },


  {
    id: 'V67-01', batch: 1, kind: 'impl', file: "schema",
    what: "触发器名被改名（等同不存在）——deleted 不再要求经删除作业",
    find: "CREATE TRIGGER IF NOT EXISTS trg_memories_deleted_requires_job",
    replace: "CREATE TRIGGER IF NOT EXISTS trg_memories_deleted_requires_job_DISABLED",
  },
  {
    id: 'V67-02', batch: 1, kind: 'impl', file: "memory",
    what: "markDeleted 去掉\"必须有删除作业\"守卫",
    find: "  if (!job) {",
    replace: "  if (false) {",
  },
  {
    id: 'V67-04', batch: 1, kind: 'impl', file: "memory",
    what: "refcountOf 把 OR 改成 AND（双向计数变单向）",
    find: "'SELECT COUNT(*) AS c FROM memory_relations WHERE from_memory_id = ? OR to_memory_id = ?',",
    replace: "'SELECT COUNT(*) AS c FROM memory_relations WHERE from_memory_id = ? AND to_memory_id = ?',",
  },
  {
    id: 'V67-05', batch: 1, kind: 'impl', file: "registry",
    what: "TRIGGER_OWN 的 name 与 DDL 不一致（typo）",
    find: "name: 'trg_memories_deleted_requires_job',",
    replace: "name: 'trg_memories_deleted_requires_job_typo',",
  },
  {
    id: 'V67-03', batch: 1, kind: 'impl', file: "memory",
    what: "deleteRelationsWithRefcount 顺手删掉对端记忆（只报告变擅自删）",
    find: "if (other && String(other) !== id) peers.add(String(other))",
    replace: "if (other && String(other) !== id) { peers.add(String(other)); db.prepare('DELETE FROM memories WHERE id = ?').run(String(other)) }",
  },


  {
    id: 'V70-01', batch: 1, kind: 'impl', file: 'archive',
    what: "V70-01 变异：export const MOVE_BODY_ENABLED = process.env.MIN",
    find: "export const MOVE_BODY_ENABLED = process.env.MIND_ARCHIVE_MOVE_BODY === '1'",
    replace: "export const MOVE_BODY_ENABLED = true",
  },
  {
    id: 'V70-02', batch: 1, kind: 'impl', file: 'archive',
    what: "V70-02 变异：  if (MOVE_BODY_ENABLED && rows.length) {",
    find: "  if (MOVE_BODY_ENABLED && rows.length) {",
    replace: "  if (false && rows.length) {",
  },
  {
    id: 'V70-03', batch: 1, kind: 'impl', file: 'archive',
    what: "V70-03 变异：    if (String(rec.crc) !== want) bad.push({ id:",
    find: "    if (String(rec.crc) !== want) bad.push({ id: rec.id ?? null, reason: 'crc_mismatch' })",
    replace: "    if (false) bad.push({ id: rec.id ?? null, reason: 'crc_mismatch' })",
  },
  {
    id: 'V70-04', batch: 1, kind: 'impl', file: 'archive',
    what: "V70-04 变异：        try { ins.run(r.id, g, pos); pos += 1; r",
    find: "        try { ins.run(r.id, g, pos); pos += 1; rebuilt += 1 } catch { /* 冲突忽略 */ }",
    replace: "        try { /* noop */ } catch { /* 冲突忽略 */ }",
  },
  {
    id: 'V70-05', batch: 1, kind: 'impl', file: 'archive',
    what: "V70-05 变异：  if (row && row.quote !== null && row.quote !==",
    find: "  if (row && row.quote !== null && row.quote !== undefined) return String(row.quote)",
    replace: "  if (row && row.quote !== null && row.quote !== undefined) return String(row.quote).trim()",
  },


  {
    id: 'V73-01', batch: 6, kind: 'impl', file: "api",
    what: "wantsGates 恒 false（审批闸不再运行）",
    find: "      const wantsGates = true",
    replace: "      const wantsGates = false",
  },
  {
    id: 'V73-02', batch: 1, kind: 'impl', file: "dlcm",
    what: "runRebuild 的 detail 变成步骤名复制（只有名字没有执行体）",
    find: "  const push = (step, ok, detail) => out.push({ step, ok, detail: String(detail) })",
    replace: "  const push = (step, ok, detail) => out.push({ step, ok, detail: String(step) })",
  },


  {
    id: 'V75-01', batch: 1, kind: 'impl', file: "decay",
    what: "decayAnchorMs 把 last_user_accessed_at 放回锚点（访问类不得参与）",
    find: "  return Math.max(created, reinforced)",
    replace: "  return Math.max(created, reinforced, (Date.parse(mem?.last_user_accessed_at ?? '') || 0))",
  },
  {
    id: 'V75-02', batch: 1, kind: 'impl', file: "eval",
    what: "sortLifecycleEvents 不再比较 event_time（只按 seq）",
    find: "    if (ta !== tb) return ta < tb ? -1 : 1",
    replace: "    if (false) return ta < tb ? -1 : 1",
  },
  {
    id: 'V75-03', batch: 1, kind: 'impl', file: "eval",
    what: "sortLifecycleEvents 的 id 兜底恒 0（同刻同 seq 顺序不定）",
    find: "    return String(a?.id ?? '') < String(b?.id ?? '') ? -1 : 1",
    replace: "    return 0",
  },
  {
    id: 'V75-04', batch: 6, kind: 'impl', file: "security",
    what: "aggregateEgress 宽松聚合（全部放行）",
    find: "    included: [...allowed, ...released],",
    replace: "    included: rows.map((r) => ({ ...r, policy: 'allow' })),",
  },
  {
    id: 'V75-05', batch: 6, kind: 'impl', file: "security",
    what: "审批不校验集合（memory_ids 变了也放行）",
    find: "  if (ids.join(',') !== (want.memoryIds ?? []).join(',')) return { ok: false, reason: 'memory_ids_changed' }",
    replace: "  if (false) return { ok: false, reason: 'memory_ids_changed' }",
  },


  {
    id: 'V76-01', batch: 2, kind: 'impl', file: "retrieval",
    what: "truncateQuote 取后缀而不是前缀（中文截断位置错）",
    find: "    text: full.slice(0, limit),",
    replace: "    text: full.slice(-limit),",
  },
  {
    id: 'V76-02', batch: 2, kind: 'impl', file: "retrieval",
    what: "truncateQuote 截断后仍声称 isVerbatim:true",
    find: "    isVerbatim: false,     // 截断后不再声称是完整逐字原话",
    replace: "    isVerbatim: true,     // 截断后不再声称是完整逐字原话",
  },
  {
    id: 'V76-03', batch: 6, kind: 'impl', file: "security",
    what: "backupRetentionDays 删掉空串判定（空 env → 0 天）",
    find: "  if (s === '') return BACKUP_RETENTION.defaultDays\n",
    replace: "",
  },
  {
    id: 'V76-04', batch: 6, kind: 'impl', file: "registry",
    what: "PUBLIC_METHODS_DECIDED 改成 true（对外名单=内部13）",
    find: "export const PUBLIC_METHODS_DECIDED = false",
    replace: "export const PUBLIC_METHODS_DECIDED = true",
  },
  {
    id: 'V76-05', batch: 1, kind: 'impl', file: 'registry',
    what: 'DOC_DIRECTIONAL_CONFLICTS 的 §5.8.5 条目被改名（方向冲突登记缺失）',
    find: "    section: '§5.8.5',",
    replace: "    section: '§5.8.5X',",
  },


  {
    id: 'V99-01', batch: 5, kind: 'impl', file: 'dlcm',
    what: "段级配额裁剪被记成\"未裁\"（quota_trimmed → kept）",
    find: "key: seg.key, cutPriority: seg.cutPriority, action: 'quota_trimmed',",
    replace: "key: seg.key, cutPriority: seg.cutPriority, action: 'kept',",
  },
  {
    id: 'V99-02', batch: 5, kind: 'impl', file: 'dlcm',
    what: '账本少一条（未动柔性段跳过最后一个 → 段集合与 cutTrace 不双向相等）',
    find: "  for (const seg of segments.filter((s) => s.cutPriority > 1 && !s.cutStage)) {\n    ladderTrace.push({",
    replace: "  const _flexKept = segments.filter((s) => s.cutPriority > 1 && !s.cutStage)\n  for (const seg of _flexKept.slice(0, Math.max(0, _flexKept.length - 1))) {\n    ladderTrace.push({",
  },
  {
    id: 'V99-03', batch: 5, kind: 'impl', file: 'dlcm',
    what: "快照七层明细少写一层（layerOrder.slice(1)）",
    find: "for (const id of layerOrder) {",
    replace: "for (const id of layerOrder.slice(1)) {",
  },
  {
    id: 'V99-04', batch: 5, kind: 'impl', file: 'dlcm',
    what: "明细失败不回滚（静默吞掉 incomplete）",
    find: "if (snapshotItemFailures > 0) throw new Error(`snapshot_items_incomplete:${snapshotItemFailures}`)",
    replace: "if (false && snapshotItemFailures > 0) throw new Error(`snapshot_items_incomplete:${snapshotItemFailures}`)",
  },
  {
    id: 'V99-05', batch: 5, kind: 'impl', file: 'dlcm',
    what: "受保护段完整性改用库里原始锚比较（preLadderText 被绕过）",
    find: ".every((s) => s.text === String(s.preLadderText ?? s.text))",
    replace: ".every((s) => s.text === String(raw[s.key] ?? s.text))",
  },


  {
    id: 'V99-06', batch: 5, kind: 'impl', file: 'dlcm',
    what: '记账 after 比真实长度多 1（自报值与事实脱钩 → B-25 链式连续）',
    find: "        before, after: seg.tokens, budgetAt: contentBudget,",
    replace: "        before, after: seg.tokens + 1, budgetAt: contentBudget,",
  },


  {
    id: 'V100-01', batch: 5, kind: 'impl', file: "dlcm",
    what: "排序退回不看 query（anyChannelHit 恒 false）",
    find: "  if (anyChannelHit) {",
    replace: "  if (false && anyChannelHit) {",
  },
  {
    id: 'V100-02', batch: 5, kind: 'impl', file: "dlcm",
    what: "禁用通道伪装成参与融合（anyChannelHit 恒 true）",
    find: "  const anyChannelHit = rankOfId.size > 0",
    replace: "  const anyChannelHit = rankOfId.size > 0 || true",
  },


  {
    id: 'D5-12b', batch: 5, kind: 'impl', file: "diag",
    what: "第二份规则集：内容改过的副本（key 序列被改）——T-06b 应红",
    find: "import { SELF_CHECKS, runSelfCheck, diagBoot } from './assembly.js'",
    replace: "import { SELF_CHECKS as ASSEMBLY_CHECKS, runSelfCheck, diagBoot } from './assembly.js'",
    also: [{ file: "diag", find: "export { SELF_CHECKS, runSelfCheck }", replace: "const SELF_CHECKS = ASSEMBLY_CHECKS.map((c, i) => ({ ...c, key: 'x' + i }))\nexport { SELF_CHECKS, runSelfCheck }" }],
  },

  // ══════════════════════════════════════════════════════════
  // v17：攻"顺序"这一格——T-06e / T-06e2 / T-06e3 存在的理由
  //   T-06b 是**序列**比较，但两端同源（声明与导出一起被改）时必然同时反 ⇒ 恒真。
  //   T-06e 系列把一端锚到**文档 §7.5 表格的 # 顺序**，于是：
  //     · 声明被换序 → T-06e 红（T-06b 仍绿，这就是"两端同源"的证据）
  //     · 只反运行时 → T-06c 红（T-06e 仍绿，声明没动）
  //     · no 对调（集合不变）→ 只有与"顺序"有关的断言能抓到
  //   期望断数（批 5 的两个判据文件合计）：S5-01=2 / S5-02=2 / S5-03=3
  // ══════════════════════════════════════════════════════════
  {
    id: 'S5-01', batch: 5, kind: 'impl', file: 'assembly',
    what: '声明数组整体反转（等价 slice().reverse()）→ T-06e + T-06e3 红；**T-06b 应仍绿**（导出与声明同源、一起反）',
    // 两处协同：① 把声明改名为内部常量 ② 在其后重新导出**反转后**的同名清单
    // ⇒ 导出端（checkDecl/selfChecks/diagBoot…）与声明端看到的是同一个反转数组
    find: 'export const SELF_CHECKS = Object.freeze([',
    replace: 'const __SELF_DECL = Object.freeze([',
    also: [{
      file: 'assembly',
      find: "  Object.freeze({ no: 10, key: 'outbox_no_dead', name: '事件 outbox 无死信', criterion: 'dead = 0', level: 'fail' }),\n])",
      replace: "  Object.freeze({ no: 10, key: 'outbox_no_dead', name: '事件 outbox 无死信', criterion: 'dead = 0', level: 'fail' }),\n])\nexport const SELF_CHECKS = Object.freeze(__SELF_DECL.slice().reverse())",
    }],
  },
  {
    id: 'S5-02', batch: 5, kind: 'impl', file: 'assembly',
    what: '只反运行时（runSelfCheck 里 SELF_CHECKS.slice().reverse().map）→ T-06c + T-06e3 红；**T-06e 应仍绿**（声明数组没动）',
    find: '  const items = SELF_CHECKS.map((c) => ({',
    replace: '  const items = SELF_CHECKS.slice().reverse().map((c) => ({',
  },
  {
    id: 'S5-03', batch: 5, kind: 'impl', file: 'assembly',
    what: '第 9 项与第 10 项的 no 对调（集合不变、只有顺序变）→ T-06e 红（预期还带出 T-06e3 / S-12）',
    find: "  Object.freeze({ no: 9, key: 'no_bom', name: '编码无 BOM', criterion: '首字节无 EF BB BF', level: 'fail' }),\n  Object.freeze({ no: 10, key: 'outbox_no_dead', name: '事件 outbox 无死信', criterion: 'dead = 0', level: 'fail' }),",
    replace: "  Object.freeze({ no: 10, key: 'no_bom', name: '编码无 BOM', criterion: '首字节无 EF BB BF', level: 'fail' }),\n  Object.freeze({ no: 9, key: 'outbox_no_dead', name: '事件 outbox 无死信', criterion: 'dead = 0', level: 'fail' }),",
  },

  // ══════════════════════════════════════════════════════════
  // v89 补靶：V（向量）/ G（图）两路新通道
  //   靶点在"接线"上，不在算法里：
  //   · V1 = 缺 queryVector 时也读库、并用零向量顶替输入（把"缺输入"伪装成"有输入"）
  //   · V2 = 坏向量行补零成 512 维（把"坏行"伪装成"合法 0 分向量"）
  //   · G1 = 种子集合从"词面命中项"放大成"全部候选"（未命中项当种子 → 被当"自身"跳过）
  //   · G2 = 参数 graphHops=0 原样传进组装路径（"参数默认关闭"吃掉整个图通道）
  //   期望的判据：batch5-assembly 的 V-1d / V-2a-V-2c / V-3b-V-3c；G-3a / G-4b
  // ══════════════════════════════════════════════════════════
  {
    id: 'V1', batch: 5, kind: 'impl', file: 'dlcm',
    what: 'V 输入准备退化：没有 queryVector 时也去读 memory_embeddings，并用零向量顶替 queryEmbedding',
    find: '    if (!db || !queryVector) return new Map()',
    replace: '    if (!db) return new Map()',
    also: [{
      file: 'dlcm',
      find: '        queryEmbedding: queryVector ?? undefined,',
      replace: '        queryEmbedding: queryVector ?? new Array(512).fill(0),',
    }],
  },
  {
    id: 'V2', batch: 5, kind: 'impl', file: 'embedding',
    what: '坏行当 0 分：fromStored 把维度不符的行**补零成 512 维**（应当返回 null 被忽略）',
    find: '    if (raw.byteLength % 4 !== 0 || raw.byteLength / 4 !== EMBEDDING_DIM) return null',
    replace: [
      '    if (raw.byteLength % 4 !== 0 || raw.byteLength / 4 !== EMBEDDING_DIM) {',
      '      const padded = new Array(EMBEDDING_DIM).fill(0)   // 坏行补零冒充 512 维（错）',
      '      if (raw.byteLength % 4 === 0) {',
      '        const bytes = new Uint8Array(raw.byteLength)',
      '        bytes.set(new Uint8Array(raw.buffer ?? raw, raw.byteOffset ?? 0, raw.byteLength))',
      '        const got = new Float32Array(bytes.buffer, 0, raw.byteLength / 4)',
      '        for (let i = 0; i < Math.min(got.length, EMBEDDING_DIM); i += 1) padded[i] = got[i]',
      '      }',
      '      return padded',
      '    }',
    ].join('\n'),
  },
  {
    id: 'V2b', batch: 5, kind: 'impl', file: 'dlcm',
    // **零向量冒充命中**的唯一把守者（实测）：
    //   V1 只在"没有 queryVector + 候选已有向量"时露头（打红 V-1d），V2 打的是**库里坏行**；
    //   只有"候选侧缺向量 → 补零当 0 分参与"才会让 V-2a / V-2b / V-2c 三条**同时**红
    //   （判据 V-2 自己的失败文案就是这么写的："若把缺向量的候选按 0 分塞进 V，就会按 id 排序"）。
    //   这条不动，V-2 整组就等于没人守。
    what: 'V 候选侧退化：缺候选向量时补零成 512 维并按 0 分参与融合（应当"退化退出"）',
    find: 'embeddingsOfCandidates.get(String(c.id)) ?? c.embedding',
    // 改法就是**删掉 `?? c.embedding` 这层兜底、换成零向量**（原作者在沙箱实测过：V-2a/V-2b/V-2c 三条全红）。
    // 不要写成 `?? c.embedding ?? new Array(512).fill(0)`——那版在 `c.embedding` 存在时会保住向量，
    // 打的是"两处都缺"，与"缺候选向量就按 0 分参与"不是同一件事。
    replace: 'embeddingsOfCandidates.get(String(c.id)) ?? new Array(512).fill(0)',
  },
  {
    id: 'G1', batch: 5, kind: 'impl', file: 'dlcm',
    // 非独立性（实测，非推测）：G1 与 G2 的红项**完全相同**（G-1a / G-3a / G-4b）。
    // 二者都能让图通道整体失效，判据当前**无法区分**"种子含未命中项"与"graphHops=0 直传"。
    // 保留两条是为了覆盖两处**代码路径**（seedsForGraph 的过滤 vs 组装路径的跳数归一），
    // 不是两处**行为**。不要为了"看起来独立"去改判据——那是伪造颗粒度。
    what: 'G 种子塞未命中项：seedsForGraph 不再只看 tf>0（词面没命中的候选也进种子）｜与 G2 **非独立**',
    find: '  const hits = scored.filter((x) => x.tf > 0)',
    replace: '  const hits = scored',
  },
  {
    id: 'G2', batch: 5, kind: 'impl', file: 'dlcm',
    // 非独立性（实测，非推测）：G2 与 G1 的红项**完全相同**（G-1a / G-3a / G-4b）。
    // 二者都能让图通道整体失效，判据当前**无法区分**"种子含未命中项"与"graphHops=0 直传"。
    // 保留两条是为了覆盖两处**代码路径**（组装路径的跳数归一 vs seedsForGraph 的过滤），
    // 不是两处**行为**。不要为了"看起来独立"去改判据——那是伪造颗粒度。
    what: 'graphHops=0 原样传下去（参数层"默认关闭"被抬进组装路径 → 图通道整体失效）｜与 G1 **非独立**',
    find: '          return Number.isFinite(v) && v > 0 ? v : 1',
    replace: '          return v',
  },

]

const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean)
const SELECTED = ONLY.length ? MUTANTS.filter((m) => ONLY.includes(m.id)) : MUTANTS

const LABEL = {
  doc: '设计文档', values: 'values.js', decay: 'decay.js', errors: 'errors.js', schema: 'schema.sql',
  extra: 'schema-extra-columns.md', extra2: 'schema-extra-constraints.md', extra3: 'schema-extra-indexes.md',
  registry: 'registry.js', amb: 'doc-ambiguities.md', pending: 'pending.js',
  recall: 'recall.js', events: 'events.js', memory: 'memory.js',
  retention: 'retention.js', epistemic: 'epistemic.js', consolidation: 'consolidation.js',
  channels: 'channels.js', retrieval: 'retrieval.js',
  emotion: 'emotion.js', relation: 'relation.js', persona: 'persona.js',
  dlcm: 'dlcm.js', assembly: 'assembly.js', diag: 'route-diag.js',
  api: 'api.js', security: 'security.js', params: 'params.js', eval: 'eval.js',
  compaction: 'compaction.js', metrics: 'metrics.js', archive: 'archive.js',
  locks: 'locks.js', cog: 'cog.js', learn: 'learn.js',
  embedding: 'embedding.js',
}

// ─────────────────────────────────────────────────────────────
// 沙箱：整树复制，绝不改工作区真文件
// ─────────────────────────────────────────────────────────────
const SANDBOX_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), `dsh-mutcheck-${process.pid}-`))
const SB_PERSONA = path.join(SANDBOX_ROOT, 'mind-persona')
const SB_NEXT = path.join(SB_PERSONA, 'next')
const SB_DOC = path.join(SB_NEXT, DOC_NAME)   // 新布局：文档在仓库根 = SB_NEXT（_doc.mjs 以 REPO=test 上一级 定位）
let sandboxAlive = true

const teardown = () => {
  if (!sandboxAlive) return
  sandboxAlive = false
  try { fs.rmSync(SANDBOX_ROOT, { recursive: true, force: true }) } catch { /* 忽略 */ }
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => { teardown(); console.error(`\n被中断，沙箱已删除：${SANDBOX_ROOT}`); process.exit(130) })
}
process.on('exit', teardown)

const FILES = {
  doc: SB_DOC,
  values: path.join(SB_NEXT, 'core', 'values.js'),
  decay: path.join(SB_NEXT, 'core', 'decay.js'),
  errors: path.join(SB_NEXT, 'core', 'errors.js'),
  schema: path.join(SB_NEXT, 'core', 'schema.sql'),
  extra: path.join(SB_NEXT, 'core', 'schema-extra-columns.md'),
  extra2: path.join(SB_NEXT, 'core', 'schema-extra-constraints.md'),
  extra3: path.join(SB_NEXT, 'core', 'schema-extra-indexes.md'),
  amb: path.join(SB_NEXT, 'core', 'doc-ambiguities.md'),
  pending: path.join(SB_NEXT, 'core', 'pending.js'),
  registry: path.join(SB_NEXT, 'core', 'registry.js'),
  recall: path.join(SB_NEXT, 'core', 'recall.js'),
  events: path.join(SB_NEXT, 'core', 'events.js'),
  memory: path.join(SB_NEXT, 'core', 'memory.js'),
  retention: path.join(SB_NEXT, 'core', 'retention.js'),
  epistemic: path.join(SB_NEXT, 'core', 'epistemic.js'),
  consolidation: path.join(SB_NEXT, 'core', 'consolidation.js'),
  channels: path.join(SB_NEXT, 'core', 'channels.js'),
  retrieval: path.join(SB_NEXT, 'core', 'retrieval.js'),
  emotion: path.join(SB_NEXT, 'core', 'emotion.js'),
  relation: path.join(SB_NEXT, 'core', 'relation.js'),
  persona: path.join(SB_NEXT, 'core', 'persona.js'),
  dlcm: path.join(SB_NEXT, 'core', 'dlcm.js'),
  assembly: path.join(SB_NEXT, 'core', 'assembly.js'),
  diag: path.join(SB_NEXT, 'core', 'route-diag.js'),
  api: path.join(SB_NEXT, 'core', 'api.js'),
  security: path.join(SB_NEXT, 'core', 'security.js'),
  params: path.join(SB_NEXT, 'core', 'params.js'),
  eval: path.join(SB_NEXT, 'core', 'eval.js'),
  compaction: path.join(SB_NEXT, 'core', 'compaction.js'),
  metrics: path.join(SB_NEXT, 'core', 'metrics.js'),
  archive: path.join(SB_NEXT, 'core', 'archive.js'),
  locks: path.join(SB_NEXT, 'core', 'locks.js'),
  cog: path.join(SB_NEXT, 'core', 'cog.js'),
  learn: path.join(SB_NEXT, 'core', 'learn.js'),
  embedding: path.join(SB_NEXT, 'core', 'embedding.js'),
}
const A_SET = {
  1: ['core-contract.test.mjs', 'persona-contract.test.mjs'],
  2: ['batch2-strength.test.mjs', 'batch2-recall.test.mjs'],
  3: ['batch3-pipeline.test.mjs', 'batch3-channels.test.mjs'],
  4: ['batch4-traits.test.mjs', 'batch4-relations.test.mjs'],
  5: ['batch5-prefix.test.mjs', 'batch5-assembly.test.mjs'],
  6: ['batch6-api.test.mjs', 'batch6-safety.test.mjs'],
  7: ['batch7-replay.test.mjs', 'batch7-metrics.test.mjs'],
  8: ['batch8-compaction.test.mjs', 'batch8-metrics.test.mjs'],
  9: ['batch9-locks.test.mjs', 'batch9-cog-learn.test.mjs'],
}
const A_FILES = [...A_SET[1], ...A_SET[2]].map((f) => path.join(SB_NEXT, 'test', 'independent', f))
const FILES_OF = (batch) => (A_SET[batch] || A_SET[1]).map((f) => path.join(SB_NEXT, 'test', 'independent', f))
const B_ENTRY = path.join(SB_NEXT, 'test', 'run-all.mjs')

/** 沙箱里每个文件的**原始字节**（变异前的内容，也是复原的唯一依据） */
const snapshot = new Map()
function captureSnapshot() {
  snapshot.clear()
  for (const p of new Set(Object.values(FILES))) snapshot.set(p, fs.readFileSync(p))
}

function buildSandbox() {
  fs.mkdirSync(SB_PERSONA, { recursive: true })
  // 整仓复制（含设计文档：`_doc.mjs` 从**仓库根**读它），但排除依赖 / 版本库 / 归档池。
  // 这三样都不是判据的输入：拷进去只会拖慢建沙箱（`.git` 每次重建都要整树重拷），
  // 且 `.git` 里若存有旧版源码，会污染 batch5-assembly 的 T-03b「活动代码副本」静态扫描口径。
  fs.cpSync(REAL_NEXT, SB_NEXT, {
    recursive: true,
    filter: (src) => !['node_modules', '.git', '_archive', 'models'].includes(path.basename(src)),
  })
  fs.copyFileSync(REAL_DOC, SB_DOC)
  const need = [...Object.values(FILES), ...A_FILES, B_ENTRY]
  const missing = need.filter((p) => !fs.existsSync(p))
  if (missing.length) throw new Error(`沙箱缺文件：\n  ${missing.join('\n  ')}`)
}

/**
 * 沙箱自愈：整轮共用一个临时目录，**外部清理（别人 rm -rf dsh-mutcheck-*）或误删**
 * 会让后续变异体写文件时 ENOENT。每个变异体开始前探一次，缺了就整树重建并重取快照。
 * 返回 true 表示发生了重建。
 */
let sandboxRebuilds = 0
function ensureSandbox() {
  const probe = path.join(SB_NEXT, 'core', 'values.js')
  if (fs.existsSync(probe) && fs.existsSync(path.join(SB_NEXT, 'core', 'registry.js'))) return false
  buildSandbox()
  captureSnapshot()
  sandboxRebuilds += 1
  return true
}

/** 写文件前保证父目录在（沙箱被删后目录也没了），并保证写入的是"原始字节或变异字节" */
function writeInSandbox(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}

// ─────────────────────────────────────────────────────────────
// 工具
// ─────────────────────────────────────────────────────────────
const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 12)
const countOccurrences = (haystack, needle) => haystack.split(needle).length - 1
const clip = (s, n = 130) => (s.length > n ? `${s.slice(0, n)}…` : s)
const adaptEol = (s, text) => (text.includes('\r\n') ? s.replace(/\n/g, '\r\n') : s.replace(/\r\n/g, '\n'))

function runNode(file) {
  const p = spawnSync(process.execPath, [file], {
    cwd: SB_NEXT, encoding: 'utf8', timeout: RUN_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024,
  })
  return {
    status: p.status,
    out: `${p.stdout || ''}${p.stderr || ''}`,
    timedOut: Boolean(p.error && p.error.code === 'ETIMEDOUT'),
    err: p.error ? String(p.error.message || p.error) : '',
  }
}

// 判据有两种汇总行格式：
//   A: 结果：N 通过 / M 失败
//   B: 断言 N 条：通过 X，失败 Y   （batch9-locks 等）
const TOTAL_RES = [
  /结果：(\d+) 通过 \/ (\d+) 失败/,
  /断言 (\d+) 条：通过 (\d+)，失败 (\d+)/,
]
function parseTotal(s) {
  for (const re of TOTAL_RES) {
    const m = re.exec(String(s ?? ''))
    if (!m) continue
    return m.length === 3
      ? { pass: Number(m[1]), fail: Number(m[2]) }
      : { pass: Number(m[2]), fail: Number(m[3]) }
  }
  return null
}

/**
 * 失败断言的 **id** 抽取（只用于报告"哪几条红了"，**不参与任何判定**）。
 *   A 级两种排版：`✗ [cls] id msg`（batch2..9）与 `· [section] name`（core/persona-contract）；
 *   批 5–9 的 id 形如 `段名/T-06e`，取最后一段。
 * 为什么需要它：只报"失败 2 条"无法区分"声明被换序"与"运行时被换序"，
 * 而这两个变异体的**结论恰好相反**（一个 T-06e 红 / 一个 T-06c 红）。
 */
function failedIdsOf(out) {
  const ids = []
  for (const line of String(out ?? '').split('\n')) {
    const m = /^\s*(?:✗|✘|·)\s*\[[^\]]*\]\s*(\S+)/.exec(line)
    if (!m) continue
    const id = m[1].split('/').pop()
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/** A 级：两个契约文件逐个跑，累加断言数 */
function runA(files = A_FILES) {
  let pass = 0, fail = 0
  const crashed = []
  const fails = []
  let evidence = ''
  let failEvidence = ''
  for (const f of files) {
    const r = runNode(f)
    if (r.timedOut) { crashed.push(`${path.basename(f)}(超时)`); continue }
    const tot = parseTotal(r.out)
    if (!tot) { crashed.push(path.basename(f)); if (!evidence) evidence = clip(r.err || r.out.split('\n').slice(-3).join(' ')); continue }
    pass += tot.pass; fail += tot.fail
    if (tot.fail > 0) {
      const stem = path.basename(f, '.test.mjs')
      for (const id of failedIdsOf(r.out)) fails.push(`${stem}:${id}`)
    }
    // 证据优先取"真的有失败"的那份文件（避免用别的文件的尾巴当证据）
    const line = r.out.split('\n').find((l) => l.trim().startsWith('· ['))
    if (tot.fail > 0 && line && !failEvidence) failEvidence = `${path.basename(f)}: ${clip(line.trim())}`
    if (!evidence) {
      if (line) evidence = clip(line.trim())
    }
  }
  return { pass, fail, crashed, fails, evidence: failEvidence || evidence, timedOut: false, noSummary: false, status: fail ? 1 : 0 }
}

/** B 级：run-all.mjs（7 个实现者测试），只作附加信息 */
function runB() {
  const r = runNode(B_ENTRY)
  const m = /合计：(\d+) 通过 \/ (\d+) 失败/.exec(r.out)
  const crashLine = /崩溃：([^\n]*)/.exec(r.out)
  const firstFail = r.out.split('\n').map((l) => l.trim()).find((l) => l.startsWith('✗')) || ''
  return {
    pass: m ? Number(m[1]) : null,
    fail: m ? Number(m[2]) : null,
    crashed: crashLine ? crashLine[1].split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [],
    evidence: clip(firstFail),
    timedOut: r.timedOut,
    noSummary: !m,
    status: r.status,
  }
}

/**
 * 对照组（v89）：某批在**未改坏**的沙箱里本来就红的断言。
 *
 * 为什么需要：仓库里可能同时有别人在修的既有缺口（实测批 5 的 W-06b、批 2 的 R25 …）。
 * 若仍按"fail > 0 即 killed"，这些既有红会让**每一个**变异体白捡 killed——数字整体失真，
 * 而且会把"这批本来就有洞"读成"变异体被抓住了"。所以：
 *   · killed = 相对对照组**新增**的红（或新增的崩溃）；
 *   · 对照组红项原样打印，人可以直接核对是哪几条。
 * 对照组每批**只跑一次**，且在干净的沙箱上跑（写在变异之前）。
 */
const controlCache = new Map()
function controlOf(batch) {
  if (!controlCache.has(batch)) controlCache.set(batch, runA(FILES_OF(batch)))
  return controlCache.get(batch)
}
const redCount = (r) => (r.fails || []).reduce((m, id) => m.set(id, (m.get(id) || 0) + 1), new Map())
/** 本轮的失败 id 减去对照组已覆盖的那些（多重集减法） */
function newRedsOf(r, ctrl) {
  const left = redCount(ctrl)
  const out = []
  for (const id of (r.fails || [])) {
    const n = left.get(id) || 0
    if (n > 0) { left.set(id, n - 1); continue }
    out.push(id)
  }
  return out
}

function killedOf(r, label, ctrl = null) {
  if (r.timedOut) return `超时（>${RUN_TIMEOUT_MS}ms）`
  if (ctrl) {
    const newCrash = (r.crashed || []).filter((c) => !(ctrl.crashed || []).includes(c))
    if (newCrash.length) return `${label} 崩溃：${newCrash.join(',')}${r.evidence ? `：${r.evidence}` : ''}`
    const gained = Number(r.fail) - Number(ctrl.fail)
    if (gained > 0) {
      const ids = newRedsOf(r, ctrl)
      return `新增失败断言 ${gained} 条${ids.length ? `：${ids.join(' ')}` : '（红项 id 与对照组重名，只能按条数归因）'}`
        + (Number(ctrl.fail) > 0 ? `｜对照组既有红 ${ctrl.fail} 条不计` : '')
    }
    return null
  }
  if (r.fail > 0) return `失败断言 ${r.fail} 条${r.evidence ? `：${r.evidence}` : ''}`
  if (r.crashed.length) return `${label} 崩溃：${r.crashed.join(',')}${r.evidence ? `：${r.evidence}` : ''}`
  if (r.noSummary) return `${label} 无结果行（status=${r.status}）`
  if (r.status !== 0) return `${label} 非零退出 status=${r.status}`
  return null
}

// ─────────────────────────────────────────────────────────────
// 0. 构建沙箱 + 数量自检
// ─────────────────────────────────────────────────────────────
const nDoc = SELECTED.filter((m) => m.kind === 'doc').length
const nImpl = SELECTED.filter((m) => m.kind === 'impl').length
if (!ONLY.length && (MUTANTS.length < 18 || nDoc < 8 || nImpl < 8)) {
  console.error(`变异体不达标：总 ${MUTANTS.length}（≥18），文档 ${nDoc}（≥8），实现 ${nImpl}（≥8）`)
  process.exit(2)
}
if (!fs.existsSync(REAL_DOC)) {
  console.error(`前置失败：找不到钉死的设计文档\n  ${REAL_DOC}\n  从副本/其它目录运行时请显式传 --doc=<钉死文档的绝对路径>`)
  process.exit(2)
}
try { buildSandbox() } catch (e) {
  console.error(`沙箱构建失败：${e.message}`)
  process.exit(2)
}

captureSnapshot()
const realHashes = { doc: sha(fs.readFileSync(REAL_DOC)) }

/**
 * 判据冻结守卫：记录**真实仓库里**所有 A 级判据文件的哈希，
 * 收尾时再算一次。运行期间有人改判据 → 本轮数字不可信，必须自己暴露。
 */
const A_TEST_REAL = [...new Set(Object.values(A_SET).flat())]
  .map((n) => path.join(REAL_NEXT, 'test', 'independent', n))
const testHashesStart = new Map(A_TEST_REAL.map((p) => [path.basename(p), sha(fs.readFileSync(p))]))

console.log('═'.repeat(78))
console.log('独立性变异检验 v89：改坏设计文档 / 实现 → 跑 A 级契约测试 → 复原 → 统计')
console.log(`  A 级（判据）：${A_FILES.map((f) => path.basename(f)).join(' + ')}`)
console.log(`  B 级（参考） ：test/run-all.mjs（7 个实现者测试）`)
console.log(`  设计文档     ：${DOC_NAME}${DOC_ARG ? '（--doc 覆盖）' : ''}`)
console.log(`  沙箱         ：${SANDBOX_ROOT}`)
console.log(`  node         ：${process.execPath}`)
console.log(`  变异体       ：${SELECTED.length} 个（文档 ${nDoc} / 实现 ${nImpl}）`
  + `${SELECTED.filter((m) => m.retired).length ? `，其中 retired ${SELECTED.filter((m) => m.retired).length} 个（不跑）` : ''}`)
console.log(`  快照哈希     ：${[...snapshot].map(([p, b]) => `${path.basename(p)}=${sha(b)}`).join('  ')}`)
console.log('═'.repeat(78))

// ─────────────────────────────────────────────────────────────
// 1. 基线：沙箱未改动时先跑一遍（批 1/2），红项登记为对照组
// ─────────────────────────────────────────────────────────────
console.log('\n[基线] 沙箱未做任何修改，先跑 A 级与 B 级…')
const SKIP_B = process.argv.includes('--no-b')
const baseA1 = runA(FILES_OF(1))
const baseA2 = runA(FILES_OF(2))
controlCache.set(1, baseA1)
controlCache.set(2, baseA2)
const baseA = {
  pass: baseA1.pass + baseA2.pass,
  fail: baseA1.fail + baseA2.fail,
  crashed: [...baseA1.crashed, ...baseA2.crashed],
  evidence: baseA1.evidence || baseA2.evidence,
  fails: [...(baseA1.fails || []), ...(baseA2.fails || [])],
}
const baseB = SKIP_B ? { pass: null, fail: null, crashed: [], evidence: '', skipped: true } : runB()
const baseALine = `基线：批1 ${baseA1.pass}/${baseA1.fail} ｜ 批2 ${baseA2.pass}/${baseA2.fail}（合计 ${baseA.pass} 通过 / ${baseA.fail} 失败）`
console.log(baseALine)
console.log(`基线（B 级）：${baseB.skipped ? '已跳过（--no-b）' : `${baseB.pass ?? '?'} 通过 / ${baseB.fail ?? '?'} 失败`}`)
if (baseA.pass === 0 && baseA.fail === 0) {
  console.error('\nA 级基线**一条断言都没跑**（不是"红"，是"没跑起来"），中止。')
  console.error(`  证据：${clip(baseA.evidence || baseA.crashed.join(','))}`)
  teardown()
  process.exit(2)
}
if (baseA.fail !== 0 || baseA.crashed.length) {
  // 不再中止：既有红登记为**对照组**，只有"对照组之外的新增红"才算 killed。
  // 这样别人同时在修的缺口（例如批 5 的 W-06b）不会给每个变异体白送一个 killed。
  console.log(`⚠ 基线（批 1/2）不是全绿：${baseA.fail} 条既有红${baseA.fails.length ? `（${baseA.fails.join(' ')}）` : ''}`
    + `${baseA.crashed.length ? `；未跑起来：${baseA.crashed.join(',')}` : ''}`)
  console.log('  → 已登记为对照组；本轮的 killed 只按"相对对照组新增的红"计。')
}
if (!SKIP_B && (baseB.fail !== 0 || baseB.crashed.length || baseB.pass == null)) {
  console.log(`⚠ B 级基线不绿（仅参考）：${baseB.pass ?? '?'} 通过 / ${baseB.fail ?? '?'} 失败 —— B 级 kill 率本轮不可信。`)
}

// ─────────────────────────────────────────────────────────────
// 2. 逐个变异：备份 → 改坏 → 跑 A → 跑 B → 复原（finally）
// ─────────────────────────────────────────────────────────────
const results = []

/** 把一个变异体展开成若干处编辑（主目标 + `also` 协同修改），逐处要求"恰好 1 次"；
 *  同一文件的多处编辑**累积**应用（否则后写会覆盖前写）。 */
function planMutation(m) {
  const edits = [{ file: FILES[m.file], label: LABEL[m.file], find: m.find, replace: m.replace }]
  for (const a of m.also || []) edits.push({ file: FILES[a.file], label: LABEL[a.file], find: a.find, replace: a.replace })
  const byFile = new Map()
  for (const e of edits) {
    const orig = snapshot.get(e.file)
    if (!orig) return { invalid: `${e.label} 不在快照里` }
    if (!byFile.has(e.file)) byFile.set(e.file, { label: e.label, orig, text: orig.toString('utf8') })
    const rec = byFile.get(e.file)
    const eolFrom = orig.toString('utf8')
    const find = adaptEol(e.find, eolFrom)
    const hits = countOccurrences(rec.text, find)
    if (hits !== 1) return { invalid: `${e.label} 中目标串出现 ${hits} 次（要求恰好 1 次）` }
    rec.text = rec.text.split(find).join(adaptEol(e.replace, eolFrom))
  }
  return { prepared: [...byFile.entries()].map(([file, r]) => ({ file, label: r.label, orig: r.orig, mutated: r.text })) }
}

for (const [i, m] of SELECTED.entries()) {
  const tag = `[${String(i + 1).padStart(2, '0')}/${MUTANTS.length}] ${m.id}`

  if (m.retired) {
    // 退役靶：该缺陷已被修好，find 串不复存在 ⇒ 不跑、不计分、不算 invalid（见文件头 `retired`）。
    results.push({ ...m, batch: m.batch || 1, verdict: 'retired', aKilled: false, bKilled: false, reason: m.retired })
    console.log(`${tag} retired  ｜ ${m.what}\n         ↳ ${m.retired}`)
    continue
  }

  const plan = planMutation(m)

  if (plan.invalid) {
    // 没命中 / 命中多次 → 变异没真正发生，记 invalid（不能算通过）
    results.push({ ...m, verdict: 'invalid', aKilled: false, bKilled: false, reason: plan.invalid })
    console.log(`${tag} invalid  ｜ ${m.what}\n         ↳ ${plan.invalid}`)
    continue
  }

  // 沙箱可能被外部清理删掉：写之前自愈，失败则重建后重试一次；仍失败记 invalid（不静默当 killed）
  let a = null
  let b = null
  let sandboxErr = null
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      if (ensureSandbox()) console.log(`         ↳ 沙箱缺失，已重建（第 ${sandboxRebuilds} 次）`)
      // 对照组：**改坏之前**在本批上跑一次（每批只跑一次，之后复用）
      if (!controlCache.has(m.batch || 1)) controlOf(m.batch || 1)
      for (const e of plan.prepared) writeInSandbox(e.file, e.mutated)
      a = runA(FILES_OF(m.batch || 1))
      b = SKIP_B ? { pass: null, fail: null, crashed: [], evidence: '', skipped: true, status: 0, noSummary: false } : runB()
      sandboxErr = null
      break
    } catch (err) {
      sandboxErr = err
      a = null
      b = null
    } finally {
      // 无论 killed / survived / 抛异常 / 超时，都必须把每一处改动复原
      try {
        for (const e of plan.prepared) writeInSandbox(e.file, e.orig)
      } catch { /* 沙箱整体没了：下面 ensureSandbox 会重建，重建后的文件天然是原始内容 */ }
    }
    if (attempt === 1) console.warn(`         ↳ 沙箱异常（${sandboxErr && sandboxErr.message}），重建后重试本变异体`)
  }
  if (!a) {
    results.push({ ...m, batch: m.batch || 1, verdict: 'invalid', aKilled: false, bKilled: false, reason: `沙箱不可用：${sandboxErr ? sandboxErr.message : '未知'}` })
    console.log(`${tag} invalid  ｜ ${m.what}\n         ↳ 沙箱不可用，本变异体未计分`)
    continue
  }
  const restoreOk = plan.prepared.every((e) => {
    try { return fs.readFileSync(e.file).equals(e.orig) } catch { return false }
  })
  if (!restoreOk) {
    console.error(`\n复原失败！${m.id} 的相关文件与备份不一致，中止。`)
    teardown()
    process.exit(2)
  }

  // ── 守卫（方法论「空集让断言通过」第三种形态）────────────────
  // 某轮 A 级 "一条断言都没跑"（崩溃/读不到文档/路径错）时，**不得记 survived**：
  // 那不是"变异体骗过判据"，是"判据根本没跑"。记 invalid 并中止整轮。
  if (a.pass === 0 && a.fail === 0) {
    results.push({ ...m, batch: m.batch || 1, verdict: 'invalid', aKilled: false, bKilled: false,
      aReason: `A 级 0 条断言（未跑起来：${(a.crashed || []).join(',') || '无结果行'}）`, bReason: null, aPass: 0, aFail: 0 })
    console.log(`${tag} invalid（A 级 0 条断言：未跑起来，不计 survived）｜ ${m.what}`)
    continue
  }
  const ctrlA = controlCache.get(m.batch || 1) || null
  const aReason = killedOf(a, 'A 级', ctrlA)
  const bReason = killedOf(b, 'B 级')
  const aKilled = aReason !== null
  const bKilled = bReason !== null
  const verdict = aKilled && bKilled ? 'A+B' : aKilled ? 'A' : bKilled ? 'B-only' : 'BOTH-MISS'
  results.push({
    ...m, batch: m.batch || 1, verdict, aKilled, bKilled, aReason, bReason,
    aPass: a.pass, aFail: a.fail, aFails: a.fails || [],
    ctrlFail: ctrlA ? ctrlA.fail : null, ctrlFails: ctrlA ? (ctrlA.fails || []) : [],
    newFails: ctrlA ? newRedsOf(a, ctrlA) : (a.fails || []),
  })

  const mark = { 'A+B': 'A killed, B killed', A: 'A killed, B 漏', 'B-only': 'A 漏 ← 只骗过 A', 'BOTH-MISS': 'A 漏 + B 漏' }[verdict]
  console.log(`${tag} ${mark.padEnd(20)}｜ ${m.what}`)
  if (aReason) console.log(`         ↳ A：${aReason}`)
  else console.log(`         ↳ A：全绿（${a.pass} 通过）`)
  // 对照组与本轮红项分开打印：前者是"仓库本来就红"的，不计入 killed
  if (ctrlA && (ctrlA.fail || (ctrlA.crashed || []).length)) {
    console.log(`         ↳ 对照组（同一批、未改坏）= ${ctrlA.pass} 通过 / ${ctrlA.fail} 失败`
      + `${(ctrlA.fails || []).length ? `：${ctrlA.fails.join('  ')}` : ''}`)
  }
  if (a.fails && a.fails.length) console.log(`         ↳ A 红项 ${a.fails.length} 条：${a.fails.join('  ')}`)
  const added = ctrlA ? newRedsOf(a, ctrlA) : []
  if (ctrlA && (ctrlA.fail > 0 || (ctrlA.crashed || []).length > 0) && added.length) {
    console.log(`         ↳ 对照外新增红 ${added.length} 条：${added.join('  ')}`)
  }
  if (!bKilled && !b.skipped) console.log('         ↳ B：全绿')
}

// ─────────────────────────────────────────────────────────────
// 3. 沙箱收尾校验（幂等）→ 删除沙箱
// ─────────────────────────────────────────────────────────────
const dirty = [...snapshot]
  .filter(([p, buf]) => { try { return !fs.readFileSync(p).equals(buf) } catch { return false } })
  .map(([p]) => p)
if (dirty.length) console.error(`\n警告：这些沙箱文件跑完后与快照不一致：\n  ${dirty.join('\n  ')}`)

// ─────────────────────────────────────────────────────────────
// 4. 汇总
// ─────────────────────────────────────────────────────────────
const valid = results.filter((r) => r.verdict !== 'invalid' && r.verdict !== 'retired')
const invalid = results.filter((r) => r.verdict === 'invalid')
const retired = results.filter((r) => r.verdict === 'retired')
const aKilledList = valid.filter((r) => r.aKilled)
const aMiss = valid.filter((r) => !r.aKilled)
const bothMiss = valid.filter((r) => !r.aKilled && !r.bKilled)
const bOnlyMiss = valid.filter((r) => r.aKilled && !r.bKilled)
const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—')

console.log('\n' + '─'.repeat(78))
console.log('逐条明细：')
for (const r of results) {
  const flag = r.verdict === 'retired' ? 'retired   ' : r.verdict === 'invalid' ? 'invalid' : r.verdict === 'A+B' ? 'killed(A+B)' : r.verdict === 'A' ? 'killed(A)  ' : r.verdict === 'B-only' ? 'A-MISS    ' : 'BOTH-MISS '
  console.log(`  ${r.id.padEnd(8)} ${flag} [${r.kind === 'doc' ? '文档' : '实现'}] ${LABEL[r.file]}`)
  console.log(`           改：${r.what}`)
  if (r.verdict === 'invalid') console.log(`           果：${r.reason}`)
  else if (r.verdict === 'retired') console.log(`           果：退役不计分（${r.reason}）`)
  else if (!r.aKilled) console.log(`           果：A 级全绿（${r.aPass} 通过）${r.bKilled ? '；B 级抓到' : '；B 级也全绿'}`)
}

console.log('\n' + '═'.repeat(78))
console.log(baseALine)
console.log(`基线（B 级）：${baseB.pass} 通过 / ${baseB.fail} 失败`)
console.log(`变异体：${aKilledList.length} killed / ${aMiss.length} survived / ${invalid.length} invalid / ${retired.length} retired`)
console.log(`A 级 kill 率：${aKilledList.length}/${valid.length} = ${pct(aKilledList.length, valid.length)}（分母不含 invalid / retired）`)
if (controlCache.size) {
  const parts = [...controlCache.entries()].sort((a, b) => a[0] - b[0])
    .map(([b, c]) => `批${b}=${c.pass}/${c.fail}${(c.fails || []).length ? `(${c.fails.join(' ')})` : ''}`)
  console.log(`对照组（未改坏时各批的基线；killed 已按"对照外新增红"计）：${parts.join(' ｜ ')}`)
}
for (const b of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
  const v = valid.filter((r) => (r.batch || 1) === b)
  const k = v.filter((r) => r.aKilled)
  const iv = invalid.filter((r) => (r.batch || 1) === b)
  const rt = retired.filter((r) => (r.batch || 1) === b)
  if (!v.length && !iv.length && !rt.length) continue
  console.log(`  批 ${b} kill 率：${k.length}/${v.length} = ${pct(k.length, v.length)}（invalid ${iv.length}${rt.length ? `，retired ${rt.length}` : ''}）`)
}
if (!SKIP_B) console.log(`B 级 kill 率：${valid.filter((r) => r.bKilled).length}/${valid.length} = ${pct(valid.filter((r) => r.bKilled).length, valid.length)}`)
if (aMiss.length) {
  console.log('存活清单（骗过 A 级 = 验收漏检）：')
  for (const r of aMiss) {
    console.log(`  ${r.id} ｜ [${LABEL[r.file]}] ${r.what} ｜ A 全绿，B ${r.bKilled ? '抓到' : '也全绿'}`)
  }
} else {
  console.log('存活清单：（空）')
}
if (bothMiss.length) {
  console.log('两者都没抓到（A 与 B 全绿）：')
  for (const r of bothMiss) console.log(`  ${r.id} ｜ [${LABEL[r.file]}] ${r.what}`)
} else {
  console.log('两者都没抓到：（空）')
}
console.log(`仅 A 级抓到 / B 级漏（${bOnlyMiss.length} 条）：${bOnlyMiss.map((r) => r.id).join(' ') || '（无）'}`)
if (invalid.length) {
  console.log('失效清单：')
  for (const r of invalid) console.log(`  ${r.id} ｜ ${r.what} ｜ ${r.reason}`)
} else {
  console.log('失效清单：（空）')
}
if (retired.length) {
  console.log('退役清单（靶已被修好、find 串不复存在；不跑、不计分、不算 invalid）：')
  for (const r of retired) console.log(`  ${r.id} ｜ ${r.what} ｜ ${r.reason}`)
} else {
  console.log('退役清单：（空）')
}
console.log(`沙箱状态：全部变异已复原${dirty.length ? '（有异常，见上）' : ''}；重建 ${sandboxRebuilds} 次；工作区真文件全程未改动（文档 ${realHashes.doc}）。`)
console.log('═'.repeat(78))

const testChanged = A_TEST_REAL
  .map((p) => {
    const now = sha(fs.readFileSync(p))
    const before = testHashesStart.get(path.basename(p))
    return now === before ? null : `${path.basename(p)} ${before} → ${now}`
  })
  .filter(Boolean)
if (testChanged.length) {
  console.error('\n⚠ 判据文件在运行期间被修改，本轮数字不可信：')
  for (const line of testChanged) console.error(`   ${line}`)
  console.error('   请等判据冻结后重跑（这是"绿必须可复现"的硬要求）。')
}

teardown()
process.exit(testChanged.length ? 2 : (aMiss.length || invalid.length ? 1 : 0))
