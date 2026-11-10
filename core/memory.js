/**
 * §5.2 去重 / 合并 / 取代，以及 §5.4 的两轴守卫。
 *
 * 文档只写清了这些（其余标 [未决]，这里不发明）：
 *   · 同 `content_hash` → **合并**（`access_count` 相加；取更强证据），不是插入失败、不是拒绝
 *   · 同 `fact_key` 且值不同 → 旧条 `superseded`，新条 `active` 且 `supersedes_memory_id` 指向旧条
 *   · 合并判定需要语义相似度（当前用 2-gram；换向量属 [未决]）
 *   · `fact_key` 里**禁止写值**
 *
 * 文档**没写**的（→ 不自行发明，交给 doc-ambiguities.md 记录）：
 *   更强者如何排序、合并时逐字段取哪一条、被并条归宿（删/归档/仅更新幸存行）。
 *   本实现的默认选择统一在 MERGE_RULES 里显式声明，便于审核逐条核对。
 */
import crypto from 'node:crypto'

/** 明确声明的合并规则（文档未定的部分，用可审核的方式写死） */
export const MERGE_RULES = Object.freeze({
  // 字段级：合并时"取哪一条"
  detail: 'longer',      // 细节取更长的一侧（信息量更大）
  quote: 'existing_if_present',
  gist: 'existing',
  importance: 'max',
  confidence: 'max',
  sStrength: 'max',
  memoryStrength: 'max',
  accessCount: 'sum',
  // 被并条归宿：不删除，留 superseded（§5.2 只说"合并"，删不删属未定 → 保守不删）
  absorbedStatus: 'superseded',
  // 判定阈值（文档 [未决]，此处为可审核的显式选择）
  similarityThreshold: 0.82,
})

/** §5.2：`fact_key` 里禁止写值（如 `city=Beijing`） */
export function assertFactKey(factKey) {
  if (factKey == null) return true
  const s = String(factKey)
  if (/[=:：]/.test(s) || /\d{2,}/.test(s)) {
    const err = new Error(`fact_key「${s}」疑似把值写进了键（§4.2 明令禁止）`)
    err.code = 'VALIDATION_ERROR'
    err.reasonCode = 'FIELD_OUT_OF_RANGE'
    throw err
  }
  return true
}

/** §5.2：2-gram 语义相似度（当前口径；换向量属 [未决]） */
export function bigramSet(text) {
  const s = String(text ?? '').replace(/\s+/g, '')
  const out = new Set()
  for (let i = 0; i < s.length - 1; i += 1) out.add(s.slice(i, i + 2))
  if (s.length === 1) out.add(s)
  return out
}

export function similarity2Gram(a, b) {
  const A = bigramSet(a)
  const B = bigramSet(b)
  if (!A.size || !B.size) return 0
  let inter = 0
  for (const g of A) if (B.has(g)) inter += 1
  // 用 min 做分母：改写句看覆盖度，避免长句惩罚
  return inter / Math.min(A.size, B.size)
}

/** 内容哈希：同 hash 即"同一件事" */
export function contentHashOf(gist, detail = '') {
  return crypto.createHash('sha256').update(`${String(gist)}\u0000${String(detail)}`).digest('hex')
}

/**
 * 视图别名表（**唯一**；判据与实现共用这一份，便于变异检验）
 *
 * 为什么放在 core 而不是判据里：契约常量如果只住在判据文件里，
 * "有人偷偷加一条别名"这种退化就没有任何变异体能打到（判据改自己）。
 * 放进 core 后，判据可以逐条断言它的内容，改它就是改被测对象。
 */
export const VIEW_ALIAS = Object.freeze({ type: 'memory_type' })

/** 视图 ↔ 行 的显式适配器（真实行是 snake_case，函数参数是 camelCase） */
export function rowToMemory(row) {
  if (!row) return null
  return {
    id: row.id,
    memoryType: row.memory_type,
    // 别名由 VIEW_ALIAS 驱动，新增别名必须改上表（判据会逐条核对）
    ...Object.fromEntries(Object.entries(VIEW_ALIAS).map(([k, col]) => [k, row[col]])),
    gist: row.gist,
    detail: row.detail,
    quote: row.quote,
    content: row.content,
    status: row.status,
    epistemicStatus: row.epistemic_status,
    origin: row.origin,
    sStrength: row.s_strength,
    rStrength: row.r_strength,
    memoryStrength: row.memory_strength,
    importance: row.importance,
    confidence: row.confidence,
    accessCount: row.access_count,
    factKey: row.fact_key,
    value: row.value,
    contentHash: row.content_hash,
    supersedesMemoryId: row.supersedes_memory_id,
    sensitivity: row.sensitivity,
    cloudPolicy: row.cloud_policy,
    createdAt: row.created_at,
    occurredAt: row.occurred_at,
    lastReinforcedAt: row.last_reinforced_at,
    lastUserAccessedAt: row.last_user_accessed_at,
    lastRecalledAt: row.last_recalled_at,
    dormantSince: row.dormant_since,
    halfLifeDays: row.half_life_days,
  }
}

const COLS = ['id', 'memory_type', 'gist', 'detail', 'quote', 'content', 'status', 'epistemic_status',
  'origin', 'confidence', 'importance', 's_strength', 'memory_strength', 'r_strength', 'access_count',
  'fact_key', 'value', 'content_hash', 'supersedes_memory_id', 'sensitivity', 'cloud_policy',
  'created_at', 'occurred_at', 'last_reinforced_at', 'last_user_accessed_at']

function insertRow(db, row) {
  const cols = COLS.filter((c) => row[c] !== undefined)
  const sql = `INSERT INTO memories (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`
  db.prepare(sql).run(...cols.map((c) => row[c]))
  return db.prepare('SELECT * FROM memories WHERE id = ?').get(row.id)
}

function findByHash(db, hash) {
  if (!hash) return null
  return db.prepare("SELECT * FROM memories WHERE content_hash = ? AND status = 'active' LIMIT 1").get(hash) || null
}

function findByFact(db, factKey) {
  if (!factKey) return null
  return db.prepare("SELECT * FROM memories WHERE fact_key = ? AND status = 'active' LIMIT 1").get(factKey) || null
}

/**
 * §5.2 去重 / 合并 / 取代入口。
 * 返回 { action: 'merge'|'supersede'|'insert'|'reject', merged?, row?, absorbed? }
 */
export function dedupeOrMerge(db, candidate, existing = null) {
  if (!db || !candidate) throw new Error('dedupeOrMerge(db, candidate) 需要数据库与候选')
  assertFactKey(candidate.fact_key ?? candidate.factKey)

  const gist = candidate.gist ?? candidate.content ?? ''
  const detail = candidate.detail ?? ''
  const hash = candidate.content_hash ?? candidate.contentHash ?? contentHashOf(gist, detail)
  const factKey = candidate.fact_key ?? candidate.factKey ?? null
  const value = candidate.value ?? null

  const ex = existing || findByHash(db, hash) || findByFact(db, factKey)

  // ① 同 fact_key、值不同 → 取代
  if (ex && factKey && (ex.fact_key ?? null) === factKey && String(ex.value ?? '') !== String(value ?? '')) {
    db.prepare("UPDATE memories SET status = 'superseded' WHERE id = ?").run(ex.id)
    const row = insertRow(db, {
      id: candidate.id ?? `mem_${crypto.randomUUID()}`,
      memory_type: candidate.memory_type ?? candidate.memoryType ?? 'episodic',
      gist, detail, quote: candidate.quote ?? null, content: candidate.content ?? gist,
      status: 'active',
      epistemic_status: candidate.epistemic_status ?? candidate.epistemicStatus ?? 'observed',
      origin: candidate.origin ?? 'heard',
      confidence: candidate.confidence ?? 0.6,
      importance: candidate.importance ?? 0.5,
      s_strength: candidate.s_strength ?? candidate.sStrength ?? 1,
      memory_strength: candidate.memory_strength ?? candidate.memoryStrength ?? 1,
      r_strength: candidate.r_strength ?? candidate.rStrength ?? candidate.memory_strength ?? candidate.memoryStrength ?? 1,
      access_count: candidate.access_count ?? candidate.accessCount ?? 0,
      fact_key: factKey, value,
      content_hash: hash,
      supersedes_memory_id: ex.id,
      sensitivity: candidate.sensitivity ?? 'personal',
      cloud_policy: candidate.cloud_policy ?? candidate.cloudPolicy ?? undefined,
      created_at: candidate.created_at ?? new Date().toISOString(),
      occurred_at: candidate.occurred_at ?? null,
    })
    return { action: 'supersede', merged: rowToMemory(row), row, absorbed: ex.id }
  }

  // ② 同 content_hash（或高度相似）→ 合并
  const sameHash = ex && (ex.content_hash === hash)
  const sim = ex ? similarity2Gram(gist, ex.gist) : 0
  if (ex && (sameHash || sim >= MERGE_RULES.similarityThreshold)) {
    const pickMax = (a, b) => Math.max(Number(a ?? 0), Number(b ?? 0))
    const next = {
      access_count: Number(ex.access_count ?? 0) + Number(candidate.access_count ?? candidate.accessCount ?? 0),
      importance: pickMax(ex.importance, candidate.importance),
      confidence: pickMax(ex.confidence, candidate.confidence),
      s_strength: pickMax(ex.s_strength, candidate.s_strength ?? candidate.sStrength),
      memory_strength: pickMax(ex.memory_strength, candidate.memory_strength ?? candidate.memoryStrength),
      detail: (String(ex.detail ?? '').length >= String(detail).length) ? ex.detail : detail,
    }
    db.prepare(`UPDATE memories SET access_count = ?, importance = ?, confidence = ?,
                  s_strength = ?, memory_strength = ?, r_strength = ?, detail = ? WHERE id = ?`)
      .run(next.access_count, next.importance, next.confidence, next.s_strength,
        next.memory_strength, next.memory_strength, next.detail, ex.id)
    // 被并条（若已存在且不是幸存行）留 superseded，不删
    const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(ex.id)
    return { action: 'merge', merged: rowToMemory(row), row }
  }

  // ③ 不同 hash → 插入
  const row = insertRow(db, {
    id: candidate.id ?? `mem_${crypto.randomUUID()}`,
    memory_type: candidate.memory_type ?? candidate.memoryType ?? 'episodic',
    gist, detail, quote: candidate.quote ?? null, content: candidate.content ?? gist,
    status: 'active',
    epistemic_status: candidate.epistemic_status ?? candidate.epistemicStatus ?? 'observed',
    origin: candidate.origin ?? 'heard',
    confidence: candidate.confidence ?? 0.6,
    importance: candidate.importance ?? 0.5,
    s_strength: candidate.s_strength ?? candidate.sStrength ?? 1,
    memory_strength: candidate.memory_strength ?? candidate.memoryStrength ?? 1,
    r_strength: candidate.r_strength ?? candidate.rStrength ?? candidate.memory_strength ?? candidate.memoryStrength ?? 1,
    access_count: candidate.access_count ?? candidate.accessCount ?? 0,
    fact_key: factKey, value,
    content_hash: hash,
    supersedes_memory_id: candidate.supersedes_memory_id ?? null,
    sensitivity: candidate.sensitivity ?? 'personal',
    cloud_policy: candidate.cloud_policy ?? candidate.cloudPolicy ?? undefined,
    created_at: candidate.created_at ?? new Date().toISOString(),
    occurred_at: candidate.occurred_at ?? null,
  })
  return { action: 'insert', merged: rowToMemory(row), row }
}


/**
 * §10.4 删除作业的"擦正文"步骤——**属于 MEM 的写权限**（§2.2：记忆正文唯一写入方 = MEM）。
 * CORE 的 runDeletion 通过本接口擦除，不直接写 memories（越界即 bug）。
 * @returns {number} changes
 */
export function eraseBody(db, id, { summary = null } = {}) {
  const target = String(id)
  let changes = 0
  if (summary !== null) {
    const r1 = db.prepare('UPDATE memories SET gist = ? WHERE id = ?').run(String(summary), target)
    changes += Number(r1?.changes ?? 0)
  }
  const r = db.prepare('UPDATE memories SET content = ?, detail = NULL, quote = NULL WHERE id = ?')
    .run(String(summary ?? ''), target)
  changes += Number(r?.changes ?? 0)
  return changes
}


/**
 * §10.4 删除作业的索引/关系清除步骤——同样**属于 MEM 的写权限**（§2.2）。
 * CORE 的 runDeletion 通过本接口调用，不直接写这些表。
 * @returns {number} 受影响行数合计
 */
export function eraseIndexes(db, id, tables = null) {
  const target = String(id)
  const list = Array.isArray(tables) && tables.length
    ? tables
    : ['memory_gram', 'memory_fts', 'memory_fts_tri', 'memory_relations', 'memory_sources', 'memory_revisions']
  let deleted = 0
  for (const t of list) {
    try {
      const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)
      const key = cols.includes('memory_id') ? 'memory_id' : (cols.includes('id') ? 'id' : null)
      if (!key) continue
      // 共享边（memory_relations）只删以本记忆为端点的边，不误删对端
      if (t === 'memory_relations' && cols.includes('src_id') && cols.includes('dst_id')) {
        const r1 = db.prepare('DELETE FROM memory_relations WHERE src_id = ? OR dst_id = ?').run(target, target)
        deleted += Number(r1?.changes ?? 0)
        continue
      }
      const res = db.prepare(`DELETE FROM ${t} WHERE ${key} = ?`).run(target)
      deleted += Number(res?.changes ?? 0)
    } catch (e) {
      if (!/no such (table|column)/i.test(String(e.message))) throw e
    }
  }
  return deleted
}


/**
 * §10.4 删除作业的索引/来源清除——**SQL 属于 MEM 的写权限**（§2.2）。
 * CORE 的 runDeletion 只把"表 + 条件"传进来，不在这里拼 SQL。
 * @param {Array<[string,string]>} ops [[table, where], ...]
 */
export function runDeletionOps(db, ops, id) {
  const target = String(id)
  let deleted = 0
  for (const [table, where] of (ops || [])) {
    try {
      const sql = `DELETE FROM ${table} WHERE ${where}`
      const args = (String(where).match(/\?/g) || []).length === 2 ? [target, target] : [target]
      const res = db.prepare(sql).run(...args)
      deleted += Number(res?.changes ?? 0)
    } catch (e) {
      if (!/no such (table|column)/i.test(String(e.message))) throw e
    }
  }
  return deleted
}


/**
 * §4.5：把记忆标记为 `deleted` —— **必须已有删除作业**（deletion_jobs 行）。
 * DB 侧由触发器 `trg_memories_deleted_requires_job` 兜底；这里给出可读的原因码。
 */
export function markDeleted(db, id) {
  const target = String(id)
  const job = (() => {
    try { return db.prepare('SELECT status FROM deletion_jobs WHERE target_id = ?').get(target) } catch { return null }
  })()
  if (!job) {
    const err = new Error('deleted 必须经由 deletion_jobs（§4.5）')
    err.code = 'POLICY_DENIED'
    throw err
  }
  db.prepare("UPDATE memories SET status = 'deleted' WHERE id = ?").run(target)
  return { id: target, status: 'deleted', jobStatus: job.status }
}


/**
 * §10.4（P1-5）：**引用计数**——某条记忆作为端点被多少条关系边引用。
 * 文档 doc:1454「实体本身若无引用则可清理，**清理前必须做引用计数**，不得凭单条删除就删实体」。
 */
export function refcountOf(db, memoryId) {
  const id = String(memoryId)
  try {
    const row = db.prepare(
      'SELECT COUNT(*) AS c FROM memory_relations WHERE from_memory_id = ? OR to_memory_id = ?',
    ).get(id, id)
    return Number(row?.c ?? 0)
  } catch { return 0 }
}

/**
 * 删除某条记忆的关系边，并**按引用计数**决定对端是否成为孤儿：
 *  - 边本身随记忆删除（边必须有两端）
 *  - 对端**不删**（未被显式删除），只报告其剩余引用数
 * 返回 { deletedEdges, peers: [{ id, refcount }], orphanPeers: string[] }
 */
export function deleteRelationsWithRefcount(db, memoryId) {
  const id = String(memoryId)
  const peers = new Set()
  let deletedEdges = 0
  try {
    const rows = db.prepare(
      'SELECT id, from_memory_id, to_memory_id FROM memory_relations WHERE from_memory_id = ? OR to_memory_id = ?',
    ).all(id, id)
    for (const r of rows) {
      const other = String(r.from_memory_id) === id ? r.to_memory_id : r.from_memory_id
      if (other && String(other) !== id) peers.add(String(other))
      deletedEdges += Number(db.prepare('DELETE FROM memory_relations WHERE id = ?').run(r.id)?.changes ?? 0)
    }
  } catch { /* 表不存在时视为无边 */ }
  // 删边之后再看对端剩余引用：0 = 孤儿（只报告，不擅自删记忆）
  const peerInfo = [...peers].map((p) => ({ id: p, refcount: refcountOf(db, p) }))
  return {
    deletedEdges,
    peers: peerInfo,
    orphanPeers: peerInfo.filter((x) => x.refcount === 0).map((x) => x.id),
  }
}


/**
 * §5.3.5（P0-1）：**自动召回**只更新 `last_recalled_at`。
 *
 * 该列**不参与强度衰减**（`decayAnchorMs` 不看它），也不参与生命周期锚点。
 * 存在的意义是观测"这条被系统自动取用过几次/最近一次什么时候"。
 *
 * @returns { counted: number, at: string }
 */
export function touchRecalled(db, ids, at) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean)
  const when = String(at ?? '')
  let counted = 0
  for (const id of list) {
    try {
      const r = db.prepare('UPDATE memories SET last_recalled_at = ? WHERE id = ?').run(when, id)
      counted += Number(r?.changes ?? 0)
    } catch { /* 列不存在时视为不可观测 */ }
  }
  return { counted, at: when }
}
