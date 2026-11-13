/**
 * 自设登记表（机器可读）——**唯一权威**
 *
 * 为什么要有这个文件：
 *   第 1 批到第 5 轮变异检验为止，反复出现同一类漏判：
 *     "登记表里写了什么" 与 "DDL 实际是什么" 没人对账。
 *   例：登记写 `relation NOT NULL`，DDL 把 NOT NULL 删了 → 标注还在，测试全绿；
 *       登记写 `content_hash 普通索引`，DDL 改成 UNIQUE → 无人读登记表。
 *
 * 根因：登记是**散文表格**，检查器只能验"这行在不在"，验不了"这行说得对不对"。
 * 解法：登记改成结构化数据，每条声明都能被逐项核对（`assertAgainstDdl`）。
 *
 * 三类分开，**不许混放**（混放已被变异检验抓到 4 次）：
 *   ENUM_OWN       枚举取值自设        ↔ schema.sql 里 `【实现自设】`
 *   CONSTRAINT_OWN 列约束自设          ↔ schema.sql 里 `【实现自设·约束】`
 *   INDEX_OWN      索引选择（非约束）  ↔ 无标注，仅本表声明
 *
 * `.md` 文件保留人读说明，但**以本文件为准**；两者不一致时以本文件为red。
 */

/** 枚举取值自设：docValues 为 null 表示文档未定义该枚举 */
export const ENUM_OWN = [
  {
    table: 'deletion_jobs', column: 'status',
    values: ['pending', 'running', 'completed', 'partially_completed', 'failed', 'pending_backup_expiry'],
    docDefined: ['completed', 'partially_completed', 'failed', 'pending_backup_expiry'],
    docRef: '§10.4',
    reason: '文档只给四种回执终态，缺"未跑/在跑"两态',
  },
  {
    table: 'approval_requests', column: 'status',
    values: ['pending', 'approved', 'denied', 'expired', 'used'],
    docDefined: null,
    docRef: '§10.2',
    reason: '文档描述审批票生命周期但未枚举状态字符串',
  },
  {
    table: 'outbox', column: 'status',
    values: ['pending', 'processing', 'done', 'dead'],
    docDefined: null,
    docRef: '§9.2',
    reason: '文档只说"退避→死信待人工"，未给状态名',
  },
  {
    table: 'traits', column: 'kind',
    values: ['basic', 'extended'],
    docDefined: null,
    docRef: '§6.3',
    reason: '文档分"6 基础 / 13 扩展"但未规定字段名与取值',
  },
  {
    table: 'persons', column: 'stage',
    values: ['stranger', 'acquaintance', 'familiar', 'close', 'dependent'],
    docDefined: null,
    docRef: '§6.5',
    reason: '文档用中文描述四个跃迁，未规定英文状态名',
  },
  {
    table: 'memory_events', column: 'kind',
    values: ['created', 'reinforced', 'corrected', 'status', 'restored', 'history_complete'],
    docDefined: null,
    docRef: '§5.8.5',
    reason: '文档只给事件语义类别（创建/强化/纠正/状态转换/恢复），未规定字符串字面量；'
      + '`history_complete` 是 Q9 裁决（2026-11-10）引入的水位标记，用于区分“事件史完整”与“只是有事件”',
  },
]

/** 列约束自设：kind ∈ not_null | positive | max_length */
/**
 * 触发器自设登记（与列约束**分开**：触发器不是列约束，混放会被"标注 ⇔ 登记"双向检查抓住）
 * 每条三字段：name（DDL 里的名字）、table、docRef；判据可据此断言 DDL 文本与登记双向一致。
 */
export const TRIGGER_OWN = [
  {
    name: 'trg_deletion_steps_keys_ins',
    table: 'deletion_jobs',
    docRef: '§10.4',
    when: "EXISTS ( SELECT 1 FROM json_each(NEW.steps_json) WHERE key NOT IN ('raw','summary','fts','vector','cache','backup','relations') )",
    reason: 'steps_json 的键集必须落在文档七步内（§10.4 七步不可扩展）',
  },
  {
    name: 'trg_deletion_steps_keys_upd',
    table: 'deletion_jobs',
    docRef: '§10.4',
    when: "EXISTS ( SELECT 1 FROM json_each(NEW.steps_json) WHERE key NOT IN ('raw','summary','fts','vector','cache','backup','relations') )",
    reason: '同上，更新路径同样不得写入七步之外的键',
  },
  {
    name: 'trg_mem_cloud_policy_derive',
    table: 'memories',
    docRef: '§10.1',
    when: 'NEW.cloud_policy IS NULL',
    reason: '§10.1 表：cloud_policy 由 sensitivity 派生（normal→allow … restricted→deny），未显式给值时自动派生',
  },
  {
    name: 'trg_memories_deleted_requires_job',
    table: 'memories',
    docRef: '§4.5',
    when: "NEW.status = 'deleted' AND NOT EXISTS (SELECT 1 FROM deletion_jobs WHERE target_id = NEW.id)",
    reason: '文档要求 deleted 必须经由删除作业；用触发器把"绕过作业置 deleted"变成 DB 层拒绝',
  },
]

export const CONSTRAINT_OWN = [
  {
    table: 'memory_relations', column: 'relation', kind: 'not_null',
    docRef: '§4.3', docDefined: false,
    reason: '文档未规定该列可空性；一条关系边没有类型即脏数据',
  },
  {
    table: 'audit_logs', column: 'detail', kind: 'max_length', value: 512,
    docRef: '§10.4', docDefined: false,
    reason: '文档只要求审计不得成为隐藏正文存储；用长度上限兜底',
  },
  {
    table: 'memories', column: 'half_life_days', kind: 'positive',
    docRef: '§4.2', docDefined: false,
    reason: '文档只说每条自己的 H、NULL 查参数；H ≤ 0 会让衰减变成增强',
  },
]

/** 索引选择（不改数据语义，因此不加标注） */
export const INDEX_OWN = [
  {
    table: 'memories', columns: ['content_hash'], unique: false,
    docRef: '§5.2', docDefined: false,
    reason: '文档要求"同 content_hash → 合并"；UNIQUE 会让第二条插入失败，把合并变成报错',
  },
]

/**
 * 文档未逐字要求、但实现需要的**额外列**
 *
 * 用途：§7.4 快照字段与 §4.2 主表列的"双向"检查——
 *   · 文档要求的列必须全在 DDL 里（少一个红）
 *   · DDL 里多出的列必须恰好等于本清单（多一个、少一个都红）
 * 这也是 DOC-09（"文档删一行就无声缩表"）的防线。
 */
export const COLUMN_EXTRA_OWN = [
  // §7.4 快照表
  { table: 'context_snapshots', column: 'session_id', docRef: '§7.4', reason: '快照与会话关联（新会话触发重建要用）' },
  { table: 'context_snapshots', column: 'created_at', docRef: '§7.4', reason: '快照自身时间' },
  { table: 'context_snapshots', column: 'text', docRef: '§7.4', reason: '组装出的正文（body_hash 是它的哈希）' },
  { table: 'context_snapshots', column: 'total_budget', docRef: '§7.4', reason: '本次生效的总预算（与 token_budget 区分：后者是实际用量）' },
  // §4.2 主表
  { table: 'memories', column: 'created_at', docRef: '§5.7', reason: '衰减与生命周期锚点，非空' },
  { table: 'memories', column: 'updated_at', docRef: '§5.7', reason: '行修改时间，便于排障' },
  {
    table: 'memories', column: 'r_strength', docRef: '§4.2',
    reason: '库内兼容列（与 memory_strength 同值，CHECK 强制相等）',
  },
  { table: 'memories', column: 'dormant_since', docRef: '§5.7', reason: 'dormant→archived 的 90 天起点（否则无法计算）' },
  // v1 首版：崩溃恢复需要 operation → 业务行的关联，否则"业务已落、终态缺失"无法判定（复核 D2）
  { table: 'memories', column: 'operation_id', docRef: '§3.2', reason: '幂等操作关联：恢复时据此判定业务是否已落地' },
  { table: 'memories', column: 'extraction_status', docRef: '§5.9', reason: '抽取状态（1A 已实现，登记以便契约核对）' },
  { table: 'memories', column: 'evaluation_status', docRef: '§5.9', reason: '评估状态（1A 已实现，登记以便契约核对）' },
]

/**
 * 表级台账（机器可读）：取代 `schema-notes.md` 里的散文表清单
 *
 * `logical` = §4.3 登记的逻辑表；`mvp` = 带 ★ 的 29 张；`docRef` 指向来源章节。
 * 文档外新增的表（`EXTRA_TABLES`）必须在 `docs` 里写明回写状态。
 */
export const TABLE_LEDGER = [

  // §8.2 LEARN 的运行时留痕（文档未在 §4.3 建表 → 文档外表，登记在此）
  // Mind Core 1A · D1（L2 授权批）：幂等键表，结构见 core/schema.sql 末尾 D1 段
  { name: 'operation_keys', logical: false, mvp: false, docRef: '1A契约§1.2', reason: '幂等键：scope + operation_id 唯一；status 四态（pending/succeeded/rejected/failed）；succeeded 必须带非空 result_ref' },
  { name: 'learnings', logical: false, mvp: false, docRef: '§8.2', reason: '提交版本 + diff 的留痕（§8.2「提交（版本+diff）」）' },
  { name: 'learning_observations', logical: false, mvp: false, docRef: '§8.2', reason: '观察期 7 天的逐次判定（before/after/verdict）' },
  { name: 'learning_rollbacks', logical: false, mvp: false, docRef: '§8.2', reason: '回滚留痕：候选/证据/diff/判据数值（§8.2 失败留痕）' },
  { name: 'stumbles', logical: false, mvp: false, docRef: '§8.2', reason: '反复踩坑计数（≥3 次才固化技能）' },

  // §5.6.1 V（向量）通道的候选向量存储（文档未在 §4.3 建表 → 文档外表，登记在此）
  { name: 'memory_embeddings', logical: false, mvp: false, docRef: '§5.6.1', reason: 'V 通道的候选向量（model/dim/vec），支持多模型与只重建向量' },
  { name: 'memories', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'memory_sources', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'memory_relations', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'memory_revisions', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'memory_conflicts', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'memory_conflict_items', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'facts', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'memory_fts', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'memory_fts_tri', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'memory_gram', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'access_log', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'context_snapshots', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'context_snapshot_items', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'intentions', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'audit_logs', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'deletion_jobs', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'approval_requests', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'quarantine', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'constitution', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'persona_versions', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'traits', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'trait_history', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'locks', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'state_kv', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'affect_events', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'persons', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'relationship_events', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'habits', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'habit_events', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'self_claims', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'goals', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'milestones', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'beliefs', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'belief_evidence', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'plans', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'plan_steps', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'decisions', logical: true, mvp: true, docRef: '§4.3' },
  { name: 'learning_candidates', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'skills', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'skill_versions', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'parameter_definitions', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'parameter_versions', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'evaluation_runs', logical: true, mvp: false, docRef: '§4.3' },
  { name: 'memory_events', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },
  { name: 'outbox', logical: false, mvp: false, docRef: null, note: '文档外新增，需回写 §4.3' },
]

/** 文档外新增的表（必须显式声明回写状态） */
export const EXTRA_TABLES = ['memory_events', 'outbox', 'learnings', 'learning_observations', 'learning_rollbacks', 'stumbles', 'memory_embeddings', 'operation_keys']

/** 台账卫生：这套登记本身是否自洽（缺字段 / 重复 / 互相矛盾） */
/**
 * 台账自洽检查（**按类别拆开**，便于逐类做"注入脏记录 → 必须报出"的自测）
 *
 * 为什么拆：v7 变异检验证明，写成一个大函数时，只要把某个类别的缺省回退改成 `?? []`，
 * 整类检查就静默空转，而调用方只验 `registryProblems() === []` 根本发现不了。
 * 拆成 5 个单类函数后，每类都能用"喂脏数据"直接验证它真的在查。
 *
 * 所有函数都接受可选参数：缺省检查真实登记表；传入即检查传入值。
 */

/**
 * 六类登记的**结构化快照**（唯一出口）
 *
 * 用途：让"汇总 = 五类之并"成为可断言的不变式。
 *   registryProblems() 的结果必须等于
 *   [...enumProblems(S.enums), ...constraintProblems(S.constraints), ...indexProblems(S.indexes),
 *    ...columnExtraProblems(S.extraColumns), ...tableProblems(S.tables, S.extras), ...串味]
 * 若组合时漏掉某一类，该等式立刻不成立。
 */
export function registrySnapshot() {
  return {
    tables: TABLE_LEDGER,
    extras: EXTRA_TABLES,
    enums: ENUM_OWN,
    constraints: CONSTRAINT_OWN,
    indexes: INDEX_OWN,
    extraColumns: COLUMN_EXTRA_OWN,
  }
}

/** 枚举取值自设的检查 */
export function enumProblems(E) {
  if (!Array.isArray(E)) throw new Error('enumProblems 必须显式传入数组（不提供默认参数，避免"缺省被改成空数组"这类静默空转）')
  const problems = []
  for (const e of E) {
    for (const f of ['table', 'column', 'values', 'docRef', 'reason']) {
      if (!e[f]) problems.push(`enum ${e.table}.${e.column} 缺 ${f}`)
    }
    if (!Array.isArray(e.values) || !e.values.length) problems.push(`enum ${e.table}.${e.column} 的 values 为空`)
    if (e.docDefined) {
      const bad = e.docDefined.filter((v) => !e.values.includes(v))
      if (bad.length) problems.push(`enum ${e.table}.${e.column} 的 docDefined 含不在 values 里的取值：${bad.join(',')}`)
      if (e.docDefined.length === e.values.length) problems.push(`enum ${e.table}.${e.column} 全部取值都有文档出处，不该登记为自设`)
    }
  }
  return problems
}

/** 列约束自设的检查 */
export function constraintProblems(C) {
  if (!Array.isArray(C)) throw new Error('constraintProblems 必须显式传入数组（不提供默认参数，避免"缺省被改成空数组"这类静默空转）')
  const problems = []
  for (const c of C) {
    for (const f of ['table', 'column', 'kind', 'docRef', 'reason']) {
      if (!c[f]) problems.push(`constraint ${c.table}.${c.column} 缺 ${f}`)
    }
    if (!['not_null', 'positive', 'max_length'].includes(c.kind)) problems.push(`constraint ${c.table}.${c.column} 的 kind 非法：${c.kind}`)
    if (c.kind === 'max_length' && !Number.isInteger(c.value)) problems.push(`constraint ${c.table}.${c.column} 缺 value`)
  }
  return problems
}

/** 索引选择的检查 */
export function indexProblems(I) {
  if (!Array.isArray(I)) throw new Error('indexProblems 必须显式传入数组（不提供默认参数，避免"缺省被改成空数组"这类静默空转）')
  const problems = []
  for (const i of I) {
    for (const f of ['table', 'columns', 'docRef', 'reason']) {
      if (!i[f]) problems.push(`index ${i.table} 缺 ${f}`)
    }
    if (typeof i.unique !== 'boolean') problems.push(`index ${i.table} 的 unique 必须是布尔`)
  }
  return problems
}

/** 文档外额外列的检查 */
export function columnExtraProblems(K) {
  if (!Array.isArray(K)) throw new Error('columnExtraProblems 必须显式传入数组（不提供默认参数，避免"缺省被改成空数组"这类静默空转）')
  const problems = []
  for (const c of K) {
    for (const f of ['table', 'column', 'docRef', 'reason']) {
      if (!c[f]) problems.push(`extraColumn ${c.table}.${c.column} 缺 ${f}`)
    }
  }
  return problems
}

/** 表级台账的检查 */
export function tableProblems(T, X) {
  if (!Array.isArray(T)) throw new Error('tableProblems.T 必须显式传入数组（不提供默认参数，避免"缺省被改成空数组"这类静默空转）')
  if (!Array.isArray(X)) throw new Error('tableProblems.X 必须显式传入数组（不提供默认参数，避免"缺省被改成空数组"这类静默空转）')
  const problems = []
  const names = T.map((x) => x.name)
  const dup = names.filter((n, idx) => names.indexOf(n) !== idx)
  if (dup.length) problems.push(`TABLE_LEDGER 重复：${[...new Set(dup)].join(',')}`)
  const logical = T.filter((x) => x.logical)
  if (logical.length !== 43) problems.push(`TABLE_LEDGER 逻辑表应为 43，实际 ${logical.length}`)
  const mvp = T.filter((x) => x.mvp)
  if (mvp.length !== 29) problems.push(`TABLE_LEDGER ★ 应为 29，实际 ${mvp.length}`)
  const extras = T.filter((x) => !x.logical)
  if (extras.length !== X.length) problems.push('TABLE_LEDGER 的文档外表数与 EXTRA_TABLES 不一致')
  for (const e of X) {
    const row = T.find((x) => x.name === e)
    if (!row || row.logical) problems.push(`EXTRA_TABLES 里的 ${e} 未在 TABLE_LEDGER 标为文档外`)
  }
  return problems
}

/** 汇总（缺省检查真实登记；传入的同名键覆盖对应类别） */
export function registryProblems(override = null) {
  const S = registrySnapshot()
  const o = override === null || override === undefined ? {} : override
  const pick = (key) => (Object.hasOwn(o, key) ? o[key] : S[key])
  const E = pick('enums')
  const C = pick('constraints')
  const I = pick('indexes')
  const K = pick('extraColumns')
  const T = pick('tables')
  const X = pick('extras')
  const problems = [
    ...enumProblems(E),
    ...constraintProblems(C),
    ...indexProblems(I),
    ...columnExtraProblems(K),
    ...tableProblems(T, X),
  ]
  // 串味：同一列不得同时登记为枚举与约束
  const enumCols = new Set(E.map((e) => `${e.table}.${e.column}`))
  for (const c of C) {
    if (enumCols.has(`${c.table}.${c.column}`)) problems.push(`${c.table}.${c.column} 同时被登记为枚举自设与约束自设`)
  }
  return problems
}


/**
 * §2.2 数据所有权（doc:§2.2「越界即 bug」）——**机器可读的物化，覆盖 schema 全部业务表**
 *   owner   = 唯一写入方（模块代号 PER / MEM / COG / DLCM / CORE / LEARN）
 *   readers = 允许读的模块集合（"全部" 记为 ['*']）
 *
 * 说明：§2.2 只列了 6 行粗粒度数据域；本表按 §2.1 模块职责把每张表落到唯一 owner。
 * **LEARN 一行是文档缺口**：§2.1 有 LEARN 模块、§8.2 有学习管线，但 §2.2 没有 LEARN 那一行；
 * 这里按 §2.1/§8.2 补上，并在 `reason` 里注明是推导而非文档原文。
 */
export const DATA_OWNERSHIP = Object.freeze([
  // §2.2 第 1 行：宪法 / 特质 / 状态 → PER
  Object.freeze({ data: '宪法/特质/状态', owner: 'PER', readers: ['*'], docRef: '§2.2',
    tables: ['constitution', 'persona_versions', 'traits', 'trait_history', 'state_kv', 'locks', 'affect_events', 'persons', 'relationship_events', 'habits', 'habit_events', 'self_claims', 'milestones'] }),
  // §2.2 第 2 行：记忆正文 / 索引 / 归档 → MEM
  Object.freeze({ data: '记忆正文/索引/归档', owner: 'MEM', readers: ['PER', 'DLCM'], docRef: '§2.2',
    reason: 'memory_embeddings 是 memories 的派生索引（V 通道候选向量），随 MEM 域一起管',
    tables: ['memories', 'memory_sources', 'memory_relations', 'memory_revisions', 'memory_conflicts', 'memory_conflict_items', 'facts', 'memory_gram', 'memory_fts', 'memory_fts_tri', 'access_log', 'intentions', 'memory_embeddings'] }),
  // §2.2 第 3 行：信念 / 目标 / 计划 → COG
  Object.freeze({ data: '信念/目标/计划', owner: 'COG', readers: ['DLCM'], docRef: '§2.2',
    tables: ['beliefs', 'belief_evidence', 'goals', 'plans', 'plan_steps', 'decisions'] }),
  // §2.2 第 4 行：上下文快照 / 快照明细 / 重建诊断 → DLCM
  Object.freeze({ data: '上下文快照/快照明细/重建诊断', owner: 'DLCM', readers: ['EVAL', 'DIAG'], docRef: '§2.2',
    tables: ['context_snapshots', 'context_snapshot_items'] }),
  // §2.2 第 5 行：隔离候选 → MEM
  Object.freeze({ data: '隔离候选', owner: 'MEM', readers: ['ADMIN', 'STATS'], docRef: '§2.2',
    tables: ['quarantine'] }),
  // §2.2 第 6 行：审计 → CORE
  Object.freeze({ data: '审计', owner: 'CORE', readers: ['ADMIN'], docRef: '§2.2',
    reason: 'append-only：任何模块可**追加**审计行，但只有 CORE 可读/清理（见 APPEND_ONLY_TABLES）',
    tables: ['audit_logs'] }),
  // 【文档缺口】§2.2 无 LEARN 行；按 §2.1 模块职责 + §8.2 学习管线推导
  Object.freeze({ data: '学习（候选/技能/观察/回滚/踩坑）', owner: 'LEARN', readers: ['PER', 'DLCM'], docRef: '§2.1/§8.2',
    reason: '§2.2 未列 LEARN 行，按 §2.1 模块职责推导', tables: ['learning_candidates', 'skills', 'skill_versions', 'learnings', 'learning_observations', 'learning_rollbacks', 'stumbles'] }),
  // 删除作业 / 审批：§10.4 与 §10.2 规定由 CORE 编排（§2.2 未单列）
  Object.freeze({ data: '删除作业/审批/删除回执', owner: 'CORE', readers: ['ADMIN', 'DIAG'], docRef: '§10.2/§10.4',
    tables: ['deletion_jobs', 'approval_requests'] }),
])

/** 某张表的唯一写入方（未登记 → null） */
export function ownerOfTable(table) {
  const t = String(table ?? '')
  const hit = DATA_OWNERSHIP.find((x) => x.tables.includes(t))
  return hit ? hit.owner : null
}

/** 某模块是否可写该表（越界 → false） */
export function mayWrite(moduleCode, table) {
  const owner = ownerOfTable(table)
  if (!owner) return true          // 未登记 = 无约束，由"表覆盖"那条判据负责
  return String(moduleCode).toUpperCase() === owner
}

/** 某模块是否可读该表 */
export function mayRead(moduleCode, table) {
  const hit = DATA_OWNERSHIP.find((x) => x.tables.includes(String(table ?? '')))
  if (!hit) return true
  return hit.readers.includes('*') || hit.readers.includes(String(moduleCode).toUpperCase())
}

/**
 * append-only 表：任意模块可**追加**（INSERT），但 UPDATE / DELETE 只允许 owner。
 * 依据：这些是"账本"而不是业务正文——"谁都能记一笔"与"谁都能改一笔"是两件事。
 */
export const APPEND_ONLY_TABLES = Object.freeze(['audit_logs', 'memory_events', 'outbox'])

/** 纯基础设施表（非业务数据，§2.2 未列；判据据此判"业务表必须有 owner"） */
export const INFRA_TABLES = Object.freeze([
  Object.freeze({ table: 'parameter_definitions', reason: '§11 参数定义（CORE 维护）' }),
  Object.freeze({ table: 'parameter_versions', reason: '§11 参数版本（CORE 维护）' }),
  Object.freeze({ table: 'evaluation_runs', reason: '§12 评测运行记录（CORE 维护）' }),
  Object.freeze({ table: 'memory_events', reason: '§5.8.5 状态事件史（CORE 记账）' }),
  Object.freeze({ table: 'outbox', reason: '§5.8 事件发件箱（CORE 记账）' }),
  Object.freeze({ table: 'operation_keys', reason: '§3.2 幂等键与终态（CORE 记账，非业务数据）' }),
])

/** 预留表：schema 里建了、本版**没有任何写入点**——登记为预留，避免"看起来是能力" */
export const RESERVED_TABLES = Object.freeze([
  Object.freeze({ table: 'memory_fts', docRef: '§5.7', reason: '全文检索侧预留：doc 要求"结构化查询**或**全文检索 100% 命中"，本版只保证结构化查询；FTS 无写入点' }),
  Object.freeze({ table: 'memory_fts_tri', docRef: '§5.7', reason: '三元组 FTS，同上，预留' }),
])

/** 文档要求但本版未建的表（判据据此断言"未建清单不得陈旧"） */
export const UNBUILT_TABLES = Object.freeze([
  Object.freeze({ table: 'memory_vectors', docRef: '§5.3', reason: 'V 通道向量索引；本版以 memory_gram 退化' }),
  Object.freeze({ table: 'rebuild_diagnostics', docRef: '§7.5', reason: '重建诊断落库；本版随 rebuild 出参返回' }),
])


/**
 * 文档**方向不一致**登记（A-4 裁决要求）：
 * `DOC_SELF_INCONSISTENCIES` 是可被文档实测驱动的集合（增删必须与实测同步），
 * 因此"方向冲突"单独登记，避免污染那一份。
 */
export const DOC_DIRECTIONAL_CONFLICTS = Object.freeze([
  Object.freeze({
    section: '§5.8.5',
    topic: 'memory_events 是"建议增加"还是"正式要求"',
    resolution: 'A-4 裁决：保留实现与判据；§5.8.5 表述后续统一为正式要求',
  }),
])

/**
 * A-7 裁决：**13 个内部可调用方法 ≠ 13 个对外公开 API**。
 * 对外名单仍待确认（`P6-PUBLIC-METHODS`）；此常量用于让判据能区分两者。
 */
export const PUBLIC_METHODS_DECIDED = false

/**
 * Q4 裁决（人类第二轮）：13 个方法的三档公开边界 + 第 14 个维护入口的定位。
 *
 * **公开边界 ≠ 权限 ≠ 审批**：进 `stable_public` 不表示免权限、免审批
 * （`memory.forget` 仍然必须真票；见 Q1 / `security.consumeApproval`）。
 *
 * `memory.maintain` 是 H-10 新增的第 14 个方法：**只在宿主维护调度下调用**，
 * 不进 13 个方法的稳定公开名单。
 */
export const API_TIERS = Object.freeze({
  stable_public: Object.freeze([
    'memory.recall', 'memory.query', 'memory.encode', 'memory.forget', 'dlcm.assemble', 'dlcm.rebuild',
  ]),
  plugin_callable: Object.freeze([
    'memory.correct', 'memory.restore', 'memory.consolidate', 'self.state', 'self.appraise',
  ]),
  internal: Object.freeze(['self.propose', 'self.commit']),
  maintenance_only: Object.freeze(['memory.maintain']),
})

/** Q4 要求的三态：名单已裁决 ≠ 已实现 ≠ 已验证 */
export const API_TIER_STATUS = Object.freeze({
  decision_status: 'decided',
  implementation_status: 'pending',
  verification_status: 'pending',
})

/**
 * 零调用者导出的**显式台账**（判据侧 `ORPHAN-EXPORTS` 的唯一豁免来源）。
 *
 * 口径：一个导出若在"其它 core 文件 + next/test 下全部 .mjs"里出现次数为 0，就必须在这里登记，
 * 并写明它为什么可以没有产品调用点。**登记 = 承认当前没人调**，不是"已经实现好了"。
 *
 * v3.2.6 §7.6 压缩四步（`layerAction` / `externalizeEvidence` / `buildSummary` /
 * `buildReinjection` / `inConsolidationWindow`）**没有**登记在这里：它们原先确实零调用者，
 * 已改为由 `compaction.runCompaction` 串成真实管线，并由 `api.dlcm.assemble` 每次组装时调用
 * ——零件能单测但没被串起来，等于四步没实现，所以是接线而非豁免。
 */
export const RESERVED_EXPORTS = Object.freeze({
  // ── 宿主侧 API：判据/宿主调用，产品路径不直接调 ──
  'registry.js:mayWrite': '§2.2 越界判定的宿主侧入口（谁可以写哪张表），由宿主与判据调用',
  'registry.js:mayRead': '§2.2 越界判定的宿主侧入口（谁可以读哪张表），由宿主与判据调用',
  'security.js:getAuthToken': '§10.5 本地令牌：由宿主启动时读取/下发，core 内不自行取令牌',
  'security.js:leaksWindow': '§10.1 残留时间窗判定：宿主做残留扫描时用，core 不做扫描',
  'security.js:deletionResidue': '§10.4 删除残留清单：宿主对账用，core 只写作业状态',
  // ── 库函数：已实现、已单测，接线留给对应批次 ──
  'memory.js:eraseIndexes': '§10.4 索引擦除的 MEM 侧接口；CORE 的 runDeletion 走的是 runDeletionOps（表+条件），本接口是宿主删除执行器的等价入口',
  'memory.js:touchRecalled': '§4.4 召回打点（只写 last_recalled_at）。默认不写是**按参数执行**：§11 `evaluation.common.update_access_on_recall=false` + A-2 裁决「自动召回不算使用，也不计入生命周期」；宿主显式开启时才调本函数',
  'archive.js:restoreFromPack': '§5.7 冷分片恢复：宿主 verify/restore 命令的入口',
  'assembly.js:checkDeclRef': '§7.4 声明路径校验的分解入口（被 runSelfCheck 内联前先用）',
  'assembly.js:runSelfCheckWithBreaker': '§7.5 带熔断的连续性自检；熔断器由宿主注入',
  'consolidation.js:learningThresholdNow': '§11 learning.threshold 的读取封装，供学习闸门调用',
  'consolidation.js:SEMANTIC_TRACE_FIELDS': '§5.5 双痕迹字段清单（口径常量，供报告与诊断）',
  'consolidation.js:keepsDualTrace': '§5.5 双痕迹校验的独立入口（语义化后复检用）',
  'constants.js:OUTBOX_RULE': '§9.2 outbox 退避规则常量（供宿主消费者实现）',
  'epistemic.js:SOURCE_PRIORITY': '§5.4 来源优先级口径（冲突参考，产品路径不需要代码判断）',
  'epistemic.js:assertAxesValid': '§4.5 双轴取值校验的独立入口（写入口已内联）',
  'errors.js:PUBLIC_CODE_VERSION': '§9.3 公共码版本号（客户端兼容声明，供宿主比对）',
  'locks.js:ENUM_OWN_LOCKS': '§6.2 锁枚举台账（供判据与治理台，运行时不读）',
  'locks.js:LOCK_ENUM_EXTRA': '§6.2 锁枚举扩展位（同上）',
  'locks.js:LAYER_LOCKS': '§6.2 层→锁映射（治理台展示用）',
  'locks.js:LOCK_SPEC_BY_KIND': '§6.2 各锁规格（治理台展示用）',
  'dlcm.js:GRAND_TOTAL': '§7.3 合计目标 2650 的口径常量（报表/诊断用）',
  'dlcm.js:AVAILABLE_BUDGET_FORMULA': '§7.3 可用预算公式的说明性导出（documented surface）',
  'route-diag.js:diagRoutes': '§7.5 诊断路由表（宿主挂载路由时用；core 不自建 HTTP）',
  'api.js:REQUEST_META_KEYS': '§9.1 RequestMeta 键清单（口径常量，供宿主与判据对齐）',
  // ── 文档口径常量 / 报告字段：供诊断与报告，产品路径不读 ──
  'eval.js:TIME_FIELDS': '§4.4/§5.8 时间字段口径（报告与诊断用）',
  'eval.js:timesOf': '§5.8 时间字段取值助手（报告用）',
  'eval.js:REPLAY_FLAGS': '§5.8.6 回放双参数口径（实验 harness 用，未跑 714 前无调用点）',
  'eval.js:REPLAY_RULES': '§5.8.2 回放硬规则清单（同上）',
  'eval.js:METRIC_NAMES': '§12.2 指标名清单（报告用）',
  'eval.js:buildReport': '§12.2/§12.4 评测报告构造器（harness 重建后才有调用点）',
  'eval.js:recallAtKCompat': '§12.2 k 值兼容入口（harness 重建后用）',
  'metrics.js:PERF_PERCENTILE_METHOD_DETAIL': '§12.2 p95 计算方法说明（报告用）',
  'metrics.js:P95_METHOD_ID': '§12.2 p95 方法标识（报告用）',
  'metrics.js:RECALL_THRESHOLDS': '§12.2 门槛登记（门槛未定，见 §15.A-1）',
  'metrics.js:THRESHOLD_DECISION': '§12.2 门槛裁决状态（同上）',
  // ── 判据改严后暴露的 5 个"可选别名/口径常量"（人类裁决 J-3：剥注释后按真实调用点判） ──
  // 它们**不是**产品路径的入口，删掉会打断变异体 E5-04/E5-05 的反向对照，故显式登记。
  'assembly.js:segmentTable2': '别名（`segmentTable` 的旧名），无调用点；保留供判据按名探测',
  'dlcm.js:SEGMENT_KEYS': '口径常量：七段键清单（PREFIX/TAIL 段表已覆盖），供诊断与报告',
  'dlcm.js:SEGMENT_SPLIT': '可选别名：产品路径用 `SEGMENT_SEPARATOR`；变异体 E5-04 的反向对照',
  'dlcm.js:TAIL_BLOCKS': '可选别名：产品路径用 `TAIL_SEGMENTS`；变异体 E5-05 的反向对照',
  'eval.js:stateAtForMemory': '别名（`events.stateAt` 的包装），无调用点；保留供判据按名探测',
  'dlcm.js:MEMORY_LAYER_CANDIDATES': '口径常量：`memory` 段的呈现层候选（C3 详情卡 / C5 长期锚点 / C6 原始档案），供诊断与判据读',
  'registry.js:API_TIERS': 'Q4 裁决登记：13 个方法的三档公开边界（口径常量，供宿主与判据读）',
  'registry.js:API_TIER_STATUS': 'Q4 裁决的三态（decided / implementation pending / verification pending），供状态台账读',
  'api.js:WRITE_METHODS': '口径清单：有副作用的方法（8 个带 key + H-10 的 maintain），供宿主/判据核对权限与审计面',
  // 裁决 R8-8（方案 2）：evidence_refs 引用尝试记录（状态机 + 历史 + 恢复重评）
  'claims.js:REF_STATUS': '引用尝试的状态枚举（valid 计入 / irrelevant·boundary·unavailable·invalid 不计）',
  'claims.js:evaluateRef': '按当前事实重评单条引用尝试（有效性 + 关联性 → 状态）',
  'claims.js:refreshRefs': '合并新旧尝试 + 按当前事实重评全部引用；状态变化只追加历史（幂等），旧格式自动升级',
  'claims.js:validIdsOf': '从 refs 记录取当前计入的记忆 id（诊断/告警用）',
  'claims.js:deriveEvidence': '判据/诊断用的纯计算版本（返回 valid/invalid/count）；生产写侧与激活侧走 refreshRefs',
  // 裁决 R8-5：0.5 是**实验参数**，不是正式阈值
  'claims.js:RELEVANCE_MIN_RATIO_EXPERIMENTAL': '关联性判定的**实验默认值** 0.5（裁决 R8-5：不得作为正式验收依据，待标注样本校准）',
  // R8-2（裁决 2026-11-10）：声称证据的关联性/有效性校验与派生计数
  'claims.js:normalizeText': '文本规范化（全角→半角、去标点/空白、小写），claim 与证据共用同一口径',
  'claims.js:tokensOf': '分词（CJK bigram + 拉丁词块），关联性判定的确定性基础',
  'claims.js:relevanceOf': '关联性判定：claim 的 token 在证据文本中的覆盖率 >= minRatio（默认 0.5）',
  'claims.js:refValidityOf': '引用有效性：记忆必须存在且非 deleted/forgotten/tombstoned/quarantined',
  'claims.js:deriveEvidence': '按当前有效引用重算：去重 + 有效性 + 关联性三道，返回 valid/invalid/count',
  // §6.6 外环（E111）：证据闸与外环顺序
  'locks.js:EVIDENCE_GATE': '§6.6 L992 证据闸（≥3 条跨 ≥7 天）；runOuterGates 使用，判据可单独测',
  'locks.js:OUTER_LOOP_GATE_ORDER': '外环顺序（证据 → 语法 → 一致性 → 预算 → 审批）；供诊断与判据核对顺序',
  // §10.5 鉴权与浏览器侧防护（P0-3）
  'server.js:authorizeFull': '统一判定入口：传输层回环 + Host/Origin/令牌/CSRF（server 与判据共用）',
  'server.js:resolveLocalToken': '本地随机令牌解析（dataDir/approval-token.txt 优先，其次环境变量）',
  'server.js:isLoopbackTransport': '传输层回环判定（与 Host 校验是两道不同的事）',
  'server.js:DEFAULT_AUTH_PROFILE': '默认 profile = development_local（§10.5 三档）',
  'server.js:AUTH_PROFILES': '再导出 security 的三档 profile，供 server 层与判据共用',
  // §9.2 outbox 消费链（第八轮 A 组缺陷④）
  'events.js:claimOutbox': '认领到期事件（条件更新保证幂等）；processOutbox 内部调用',
  'events.js:recoverStuckOutbox': '回收租约过期的 processing（崩溃恢复）；processOutbox 内部调用',
  'events.js:processOutbox': '消费一批事件：成功→done，失败→1s/2s/4s 退避，达 maxAttempts→dead（memory.maintain 调用）',
  'events.js:outboxStats': '按状态计数（自检 #10 与诊断端点共用同一出口）',
  'events.js:backoffMsFor': '指数退避毫秒数（1s→2s→4s，cap 5min）',
  'assembly.js:SELF_CHECK_CAPABILITIES': '自检项能力边界（§7.5 #4 裁决：只做内容一致性，不宣称生命周期验证）',
  // 备份保留期与墓碑重放（A-10 加严）：只读规划，不写库
  'backup.js:planRestore': '恢复计划（可恢复/被墓碑挡住/超期），纯规划不写库；由管理员恢复流程调用',
  'backup.js:replayTombstones': '墓碑重放：回答"备份里哪些 id 已被删除"，只读',
  'backup.js:backupAgeState': '备份年龄与超期判定（保留期 30 天，逻辑时钟）',
  'backup.js:BACKUP_RETENTION_DAYS': 'A-10：备份保留期天数（运维常量，不是 §11 的 16 键）',
  'backup.js:BACKUP_RETENTION_SOURCE': '保留期策略来源（指向 security.js 的唯一定义，避免同名导出两份）',
  // 最小 HTTP 层（A1）：只承诺 GET /api/diag/boot
  'server.js:createServer': '创建只读诊断 HTTP server（不 listen，由调用方决定端口与生命周期）',
  'server.js:listenEphemeral': '测试用：listen 到 127.0.0.1:0 并返回 {server,url,close}',
  'server.js:authorize': '鉴权：有 token 时校验 Bearer；无 token 时只允许回环地址',
  'server.js:DIAG_ROUTE': '唯一对外路由的声明（与 route-diag.ROUTES 同源）',
  'embedding.js:backfill': 'B4：补算缺失向量（异步；assemble/maintain 都是同步的，故单独入口）',
  // V（向量）通道的本地推理供给层：以下导出**由宿主/维护任务调用**，core 内部只用到 loadEmbeddings
  'embedding.js:embedText': '文本 → 512 维归一向量（本地 ONNX 模型；assemble 是同步函数，queryVector 由调用方先算）',
  'embedding.js:embedTexts': '批量版本（顺序执行，失败项为 null 而不是零向量）',
  'embedding.js:cosine': '余弦相似度（库函数，判据与诊断用）',
  'embedding.js:localModelStatus': '本地模型是否就位（只看文件，供登记/诊断）',
  'embedding.js:embeddingRuntimeStatus': '运行时加载失败原因（不抛，供诊断）',
  'embedding.js:saveEmbeddings': '把候选向量写入 memory_embeddings（宿主维护任务调用）',
  'embedding.js:missingEmbeddingIds': '缺向量的记忆 id（宿主补算用）',
  'embedding.js:MODEL_ID': '模型标识（写进 memory_embeddings.model，换模型时可区分）',
  'embedding.js:EMBEDDING_DIM': '向量维度（512，落库前校验）',
  'embedding.js:MODEL_DIR': '本地模型目录（诊断用）',
  'embedding.js:REPO_ROOT': '仓库根（模型路径解析基准）',

  'channels.js:SIX_CHANNEL_STATUS': 'P-7 裁决要求的状态登记：{declared, active, disabled, overall}；'
    + 'overall 恒为 partial（V/G 未实现），**不允许**写入 verified；供台账与判据读"哪些通道真参与融合"',
})
