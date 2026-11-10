/**
 * 小节归属表（**稳定**，不随实现消失）
 *
 * 与 `PENDING_IMPLEMENTATIONS` 的分工：
 *   · 本表回答"哪一节由哪一批负责"——**永远不会因为实现完成而删行**
 *   · 待批表回答"这一批还没做什么"——实现完就必须删行（否则"没做"看起来像"做完"）
 *
 * 为什么必须分开：批 1 的判据曾把待批表的 25 个 id 逐字钉死，批 2 又要求
 * "实现了就必须从待批表移走"——两条规则直接打架。分成两张表后两边的判据都能成立。
 */
export const SECTION_OWNERSHIP = [
  // 批 1：基础层
  { section: '§4.1', batch: 1, topic: '逻辑表目录与四级口径' },
  { section: '§4.2', batch: 1, topic: 'memories 主表列集' },
  { section: '§4.3', batch: 1, topic: '43 张表清单与 ★ 标记' },
  { section: '§4.4', batch: 2, topic: '访问记录（actor + access_source 合取）' },
  { section: '§4.5', batch: 1, topic: '两轴：status 与 epistemic_status' },
  { section: '§5.2', batch: 2, topic: '去重 / 合并 / 取代' },
  { section: '§5.3', batch: 2, topic: 'S / memory_strength / I 三数' },
  { section: '§5.3.1', batch: 2, topic: 'retention_factor' },
  { section: '§5.4', batch: 2, topic: '认知状态与来源' },
  { section: '§5.5', batch: 2, topic: '巩固作业' },
  { section: '§5.6', batch: 3, topic: '六路通道与融合' },
  { section: '§5.6.1', batch: 2, topic: '通道权重' },
  { section: '§5.6.2', batch: 2, topic: '准入 / 复合分 / 干扰 / MMR' },
  { section: '§5.6.3', batch: 2, topic: '三档与降档顺序' },
  { section: '§5.7', batch: 2, topic: '生命周期作业与恢复' },
  { section: '§5.8', batch: 2, topic: '时间语义与事件回放' },
  { section: '§6.3', batch: 4, topic: '人格六基础维（规则正文本版未决）' },
  { section: '§6.4', batch: 4, topic: 'appraisal / 情绪 / PAD' },
  { section: '§6.5', batch: 4, topic: '关系与阶段' },
  { section: '§6.6', batch: 4, topic: '漂移预算与成长弧线' },
  { section: '§7.2', batch: 5, topic: '稳定前缀' },
  { section: '§7.3', batch: 5, topic: '预算分配' },
  { section: '§7.4', batch: 5, topic: '组装 11 步与裁剪' },
  { section: '§7.5', batch: 5, topic: '自检与熔断' },
  { section: '§9.2', batch: 2, topic: 'outbox 同事务' },
  { section: '§9.3', batch: 6, topic: '错误码与响应形状' },
  { section: '§10.1', batch: 6, topic: '隐私闸与派生' },
  { section: '§10.2', batch: 6, topic: '审批票（单次使用、绑定 action_hash）' },
  { section: '§10.4', batch: 6, topic: '删除作业七步' },
  { section: '§10.5', batch: 6, topic: '鉴权与浏览器防护' },
  { section: '§9.1', batch: 6, topic: '内外部接口方法' },
  { section: '§5.8.5', batch: 2, topic: '回放事件史' },
  { section: '§11', batch: 1, topic: '参数表（16 键）' },
  { section: '§12.2', batch: 7, topic: '评测指标' },
  { section: '§6.2', batch: 7, topic: '宪法与锁（五锁 × 四闸）' },
  { section: '§7.6', batch: 7, topic: '压缩协同与生命周期' },
  { section: '§8.1', batch: 7, topic: 'COG 认知层' },
  { section: '§8.2', batch: 7, topic: 'LEARN 学习层' },
]

/** 某小节归属哪一批 */
export function ownerBatchOf(section) {
  const row = SECTION_OWNERSHIP.find((x) => x.section === section)
  return row ? row.batch : null
}

/**
 * 待实现登记（可被检查脚本读取；v2：加稳定 id 与文档锚）
 *
 * 为什么需要这个文件：
 *   · 设计文档里有些内容属于后续批次（如 §6.4 的 12×6 情绪方向表属批 4）
 *   · 若不登记，检查脚本只能二选一：静默放过（假通过）或判红（但那是"还没轮到"，不是"做错了"）
 *
 * v2 新增两个字段，针对两处实测漏洞：
 *   · `id`        —— 稳定标识。删掉一条、或把两条合并，检查脚本用**集合相等**就能发现
 *                    （v1 只靠 `docRef` 关键词，删一条会被同节其它条目蒙混）
 *   · `docAnchor` —— 该条目依赖的文档**原文片段**。文档被改动（哪怕只改一个符号）时，
 *                    锚点不再命中 → 判红，迫使"改文档就同时改台账"，而不是悄悄漂移
 *
 * 纪律：
 *   · 每条必须有 id / docRef(§) / batch(整数) / docAnchor
 *   · 到了目标批次仍未实现 → 应从本表移入实现；`overdue(nowBatch)` 会报出来
 *   · "实现自设"（文档没有、我们加的）**不得**写这里 → 去 `schema-extra-columns.md`
 *   · 已实现的东西**不得**留在表里（`implementedButStillPending()` 用来查这个）
 */

export const PENDING_IMPLEMENTATIONS = [
  // ══ 批 2：记忆核心 ══

  // ══ 批 3：六路检索 ══

  // ══ 批 4：人格 ══
  {
    id: 'P4-RULE-BODIES',
    probeExport: ['BASIC_TRAIT_RULES', 'RULE_BODIES'],
    item: '6 基础维的 18 条规则正文（文档 §15-5 标 [未决]）',
    docRef: '§6.3',
    batch: 4,
    docStatus: 'undecided',
    docAnchor: '6 个基础维的 18 条规则正文',
    anchorRef: '§15',
  },

  // ══ 批 5：注入组装 ══

  // ══ 批 6：接口与安全 ══
  {
    id: 'P6-APPROVAL-BIND',
    // 2026-11-09：`consumeApproval` 与 `approval_requests` 已落地（安全模块提供原子消费 +
    // §10.1.1 的 action_hash / 过期 / 单次使用校验，api.memory.forget 已真实调用），
    // 因此探针收窄为**仍未实现的那一半**：宿主侧的"发起审批"入口。
    probeExport: ['requestApproval'],
    item: '审批票的**请求入口**（宿主侧发起审批）+ 二次使用在真实链路上被拒的端到端断言',
    docRef: '§10.2',
    batch: 6,
    docAnchor: 'action_hash',
    anchorRef: '§10.1.1',
  },

  // ══ 批 7：评测 ══
  {
    id: 'P7-EVAL-AB',
    probeExport: ['EVAL_BASELINE_TABLE', 'BASELINE_TABLE'],
    item: '实验 A/B 与 lifecycle-filter-loss 的计算',
    docRef: '§12.2',
    batch: 7,
    docAnchor: 'lifecycle-filter-loss@5',
    anchorRef: '§5.8.4',
  },


  // ─── 正文 [未决] 主题登记（§12.6 #23） ───
  { id: 'P2-ENTITY-MAP', probeExport: ['__pending_p2_entity_map'], item: '§4.1 四级实体口径与逻辑表映射（logical→mvp→sql→implementation）',
    docRef: '§4.1', batch: 2, docStatus: 'undecided', docAnchor: '四级口径', anchorRef: '§4.1' },
  { id: 'P2-AUTORECALL-IS-USE', probeExport: ['__pending_p2_autorecall_is_use'], item: '被自动召回是否算一次使用（last_recalled_at 是否计入）',
    docRef: '§5.7', batch: 2, docStatus: 'undecided', docAnchor: '被自动注入', anchorRef: '§5.7' },
  { id: 'P7-TWO-THRESHOLDS', probeExport: ['__pending_p7_two_thresholds'], item: '两个指标的门槛（先跑基线再定，不得先拍百分比）',
    docRef: '§12.2', batch: 7, docStatus: 'undecided', docAnchor: '先跑基线再定', anchorRef: '§12.2' },
  { id: 'P2-MEMORY-EVENTS', probeExport: ['__pending_p2_memory_events'], item: '是否落地 memory_events 事件表（由实现成本决定）',
    docRef: '§5.8.5', batch: 2, docStatus: 'undecided', docAnchor: 'memory_events', anchorRef: '§5.8.5' },
  { id: 'P5-ANCHOR-120', probeExport: ['__pending_p5_anchor_120'], item: '锚超过 120 字时的处置（不得静默截断）',
    docRef: '§7.2', batch: 5, docStatus: 'undecided', docAnchor: '120 字', anchorRef: '§7.2' },
  { id: 'P7-HOST-COMPACTION', probeExport: ['__pending_p7_host_compaction'], item: '§7.6 宿主压缩边界（插件判定水位 / 宿主执行 / 不支持时 degraded）',
    docRef: '§7.6', batch: 7, docStatus: 'undecided', docAnchor: '宿主压缩', anchorRef: '§7.6' },
  { id: 'P6-PUBLIC-METHODS', probeExport: ['__pending_p6_public_methods'], item: '对外暴露方法究竟几个（需以实际工具清单与路由逐项核对）',
    docRef: '§9.1', batch: 6, docStatus: 'undecided', docAnchor: '对外暴露方法', anchorRef: '§9.1' },
  { id: 'P6-TOOL-METHOD-MAP', probeExport: ['__pending_p6_tool_method_map'], item: '24 工具 → 13 方法映射表（每工具至少映射一个方法）',
    docRef: '§9.1', batch: 6, docStatus: 'undecided', docAnchor: '24 工具', anchorRef: '§9.1' },
  { id: 'P6-CODE-MIGRATION', probeExport: ['__pending_p6_code_migration'], item: '旧码 → 新码的兼容映射表',
    docRef: '§9.3', batch: 6, docStatus: 'undecided', docAnchor: '代码常量', anchorRef: '§9.3' },
  { id: 'P6-BACKUP-RETENTION', probeExport: ['__pending_p6_backup_retention'], item: '备份保留期默认值（§11 与代码里均无该键）',
    docRef: '§10.4', batch: 6, docStatus: 'undecided', docAnchor: 'backupRetentionDays', anchorRef: '§10.4' },
  { id: 'P5-PRECISION-PROD', probeExport: ['__pending_p5_precision_prod'],
    item: 'applyPrecision 的生产调用点', docRef: '§5.6.3', batch: 5, docStatus: 'undecided',
    docAnchor: '按天生成', anchorRef: '§5.6.3' },
  { id: 'P6-SCORE-WEIGHTS', probeExport: ['__pending_p6_score_weights'],
    item: '综合评分的维度权重', docRef: '§6.3', batch: 6, docStatus: 'undecided',
    docAnchor: '重复计权', anchorRef: '§6.3' },
  { id: 'P7-INJECT-UNIQUE', probeExport: ['__pending_p7_inject_unique'],
    item: '注入唯一的注册载体', docRef: '§7.5', batch: 7, docStatus: 'undecided',
    docAnchor: '注入唯一', anchorRef: '§7.5' },
  { id: 'P7-PRODUCTION-RECALL', probeExport: ['__pending_p7_production_recall'], item: 'production-recall@5 门槛（先跑基线再定）',
    docRef: '§12.2', batch: 7, docStatus: 'undecided', docAnchor: 'production-recall@5', anchorRef: '§12.2' },
  { id: 'P7-ENDTOEND-P95', probeExport: ['__pending_p7_endtoend_p95'], item: 'end_to_end_p95 门槛（由 provider 决定）',
    docRef: '§12.2', batch: 7, docStatus: 'undecided', docAnchor: 'end_to_end_p95', anchorRef: '§12.2' },

]

const BY_ID = new Map(PENDING_IMPLEMENTATIONS.map((p) => [p.id, p]))

/** 按 id 取（检查脚本用它做集合比较，避免关键词误命中） */
export function pendingById(id) {
  return BY_ID.get(id) || null
}
export function pendingIds() {
  return PENDING_IMPLEMENTATIONS.map((p) => p.id)
}

/** 关键词匹配（保留兼容；新检查建议用 id） */
export function hasPending(keyword) {
  return PENDING_IMPLEMENTATIONS.some((p) => p.item.includes(keyword) || p.docRef.includes(keyword) || p.id.includes(keyword))
}

export function pendingByBatch(batch) {
  return PENDING_IMPLEMENTATIONS.filter((p) => p.batch === batch)
}

/** 迟到项：到第 N 批时，batch ≤ N 的条目必须已清零 */
export function overdue(nowBatch) {
  return PENDING_IMPLEMENTATIONS.filter((p) => Number(p.batch) <= nowBatch)
}

/** 台账卫生：缺字段 / 重复 id / batch 非整数 —— 供检查脚本断言"台账本身是干净的" */
export function ledgerProblems() {
  const problems = []
  const seen = new Set()
  const seenIds = new Set()
  const seenAnchors = new Map()
  for (const p of PENDING_IMPLEMENTATIONS) {
    if (p.id) {
      if (seenIds.has(p.id)) problems.push(`duplicate id: ${p.id}`)
      seenIds.add(p.id)
    }
    if (p.docAnchor) {
      const key = `${p.anchorRef ?? ''}#${p.docAnchor}`
      if (seenAnchors.has(key)) problems.push(`duplicate anchor: ${key} (${seenAnchors.get(key)} / ${p.id})`)
      seenAnchors.set(key, p.id)
    }
    for (const f of ['id', 'item', 'docRef', 'batch', 'docAnchor']) {
      if (p[f] === undefined || p[f] === null || p[f] === '') problems.push(`${p.id || '?'} 缺字段 ${f}`)
    }
    if (!Number.isInteger(p.batch)) problems.push(`${p.id} 的 batch 不是整数（${p.batch}）`)
    if (typeof p.docRef === 'string' && !p.docRef.startsWith('§')) problems.push(`${p.id} 的 docRef 未以 § 开头（${p.docRef}）`)
    if (seen.has(p.id)) problems.push(`重复 id：${p.id}`)
    seen.add(p.id)
  }
  return problems
}

/** 文档锚是否仍在当前文档里（文档被改动 → 锚点失效 → 迫使同步台账） */
export function anchorMissingIds(docText) {
  return PENDING_IMPLEMENTATIONS
    .filter((p) => !docText.includes(p.docAnchor))
    .map((p) => p.id)
}

/**
 * §12.6 #24「项数自洽」在**文档自身**失守的条目。
 * 判据会与文档实际不符项做**集合相等**：文档修好一条，这里必须跟着删一条。
 *
 * 登记口径：这里每一条都必须是"**当前钉死的那份设计文档**里仍然存在"的偏差。
 * 文档修好而登记没删 → 判据 B15-06 / core-contract 都会红（集合不等）。
 */
export const DOC_SELF_INCONSISTENCIES = Object.freeze([
  // 规则 A（计数）：§15.A 标题写「11 条」，该节表格实列 12 行
  '§15.A:11≠12',
  // 规则 B（重号）：§15.A 行号 1–12 与 §15.B 行号 12–18 交叉
  '§15.A/§15.B:重号12',
  // 规则 C（声明项数）：§12.6 声明「第 15–17 项」共 3 项，其下表实列 7 行
  '§12.6:3≠7',
  // 规则 D（补丁号前缀）：~~§16.4 表里 P1-10/P1-11/P1-12 裸写~~ —— **已于 v3.2.7 修复**。
  //   v3.2.7 的 R4 把这三处补成 `V322-P1-10 / V322-P1-11 / V322-P1-12`（脚本 scripts/build-v327.mjs
  //   的定点替换，v3.2.6 未动）。按"文档修复后必须同步改登记"的裁决，这一条从登记里删除；
  //   判据侧的规则 D **没有删**：`batch8-compaction` 的 B15-06 仍会实测裸编号，一旦再出现，
  //   实测集多一条而登记没有 → 集合不等 → 红（B22-02 亦然，期望 0 条）。
])
