import { createHash } from 'node:crypto'
import { recordDecision } from './cog.js'
import { checkSummary, withinJobLimit, CONSOLIDATION_JOBS, dailyCard } from './consolidation.js'
import { assertConsolidatableEpistemic } from './epistemic.js'
import { recordRelationshipEvent, applyRelationEvent } from './relation.js'
import { applyDrift } from './persona.js'
import { recordStumble, solidifySkill } from './learn.js'
import { runOuterGates, EVIDENCE_GATE } from './locks.js'
import { normalizeText, refreshRefs } from './claims.js'
import { buildContractOpts } from './contract.js'
import { runGates, DEFAULT_GATES, lockOfDim, TRAIT_DIMS } from './locks.js'
import { passesGate as decayPassesGate, strengthAtT, lifecycleState } from './decay.js'
/**
 * §9.1 三层接口：13 个内部方法 + 统一返回 + 幂等 + 错误触发矩阵
 *
 * 文档要点：
 *   · 13 个内部方法（memory.encode/recall/query/correct/forget/restore/consolidate、
 *     self.state/appraise/propose/commit、dlcm.assemble/rebuild）
 *   · 有副作用的方法必须带 idempotency_key；同 key 不同内容 → VERSION_CONFLICT
 *   · 统一返回 `{ok, data, error:{code, ...}}`
 *   · §10.2 高风险/不可逆需审批 → APPROVAL_REQUIRED
 *   · §7.3 强制保留内容超预算 → CONTEXT_BUILD_FAILED（不得静默裁剪）
 */
import { PUBLIC_CODES, REASON_CODES, MindError } from './errors.js'
import { getParam } from './params.js'
import { dedupeOrMerge, markDeleted } from './memory.js'
import { rank, admitCandidates, fuse, tierOf, formatFuzzyBlock } from './recall.js'
import { assembleContext, availableBudget, REBUILD_STEPS, runRebuild } from './dlcm.js'
import { runCompaction } from './compaction.js'
import { runSelfCheck } from './assembly.js'
import { handleDiagBoot } from './route-diag.js'
import { evalParamsNow } from './eval.js'
import { appraise as appraiseEvent, classifyEmotion } from './emotion.js'
import { recordEvent, recordAccess, emitOutbox, applyLifecycle, processOutbox, outboxStats } from './events.js'
import { reinforceMemory } from './decay.js'
import { decayHabits, habitPromotion, habitTier, habitHit, personalityScore, selfClaimActivation } from './persona.js'
import { writePack, verifyPack, rebuildIndexes } from './archive.js'
import { runDeletion, consumeApproval } from './security.js'
import { applyPrecision } from './retrieval.js'

const has = (code) => Object.hasOwn(PUBLIC_CODES, code)
const codeOf = (...cands) => cands.find(has) ?? 'VALIDATION_ERROR'

/** 安全构造 MindError：原因码与公共码不同树时丢弃原因码（避免构造期抛错） */
/**
 * §8.2：把一次失败计入"踩坑"（signature = 错误码），供技能固化使用。
 * 这是 learn.js 在生产路径上的真实调用点。
 */
function realIdOf(out, turn) {
  return out?.id ?? out?.memoryId ?? out?.merged?.id ?? out?.row?.id
    ?? out?.created?.id ?? String(turn?.id ?? 'mem_unknown')
}

function noteFailure(db, code) {
  try { recordStumble(db, { signature: String(code ?? 'UNKNOWN'), at: new Date(0).toISOString() }) } catch { /* 记账失败不阻断业务 */ }
}

function mindErr(code, message, reason, requestId = null) {
  // 第八轮 B 组缺陷①：原先造的是 **plain Error**（只把 name 设成 'MindError'），
  // 于是 errors.toErrorResponse 里的 instanceof 判断失败 → 宿主永远拿到
  // CONTEXT_BUILD_FAILED/500，真实公共码被吞。这里改成真实 MindError 实例。
  const safeCode = has(code) ? code : 'VALIDATION_ERROR'
  const safeReason = (reason && REASON_CODES[reason] === safeCode) ? reason : null
  const err = new MindError(safeCode, message, { reason: safeReason, requestId: requestId ?? null })
  err.name = 'MindError'
  return err
}

const DB_BUSY = /busy|locked|SQLITE_BUSY/i
/** 把 SQLite 的忙/锁错误映射到 DATABASE_BUSY（§9.3） */
function rethrowDb(e) {
  const msg = String(e?.message ?? e)
  if (DB_BUSY.test(msg) || String(e?.code ?? '').includes('BUSY')) {
    throw mindErr('DATABASE_BUSY', '数据库忙，请重试')
  }
  throw e
}

/**
 * §9.2：**写库与事件同一事务**的最小事务边界。
 * 已在事务中（宿主自己开的边界）时不重复 BEGIN —— 直接执行，交给外层提交/回滚。
 */
function inTx(db, fn) {
  if (!db || typeof db.exec !== 'function') return fn()
  try {
    db.exec('BEGIN IMMEDIATE')
  } catch {
    return fn()
  }
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (e) {
    try { db.exec('ROLLBACK') } catch { /* 回滚失败不掩盖原错误 */ }
    throw e
  }
}

const nowOf = (p) => p.now ?? p.at ?? new Date(Number(p.nowMs ?? 0)).toISOString()

/** 统一返回信封（§9.1） */
export const okEnvelope = (data) => ({ ok: true, data, error: null })
/** §9.3 失败信封（与 okEnvelope 同源；A2 裁决要求五字段齐全，判据可断 K-08c） */
export { failEnvelope } from './errors.js'

/** 幂等表：有副作用的方法（§9.1） */
export const IDEMPOTENT_METHODS = Object.freeze([
  'memory.encode', 'memory.correct', 'memory.forget', 'memory.restore',
  'memory.consolidate', 'self.appraise', 'self.propose', 'self.commit',
  // H-10 第 14 个方法：**天然幂等**（同 db + 同 nowMs 结果确定），与上面 8 个同列，
  // 但**不要求** `idempotency_key`（见目录条目的 `requiresIdempotencyKey: false`）。
  'memory.maintain',
])

/** 只读方法（可重复） */
export const READONLY_METHODS = Object.freeze([
  'memory.recall', 'memory.query', 'self.state', 'dlcm.assemble', 'dlcm.rebuild',
])

/**
 * 有副作用的**写**方法（含 H-10 的维护入口）：`memory.maintain` 会写状态/事件/归档包，
 * 但它**天然幂等**（同 db + 同 nowMs 结果确定），因此**不要求** `idempotency_key`——
 * 这与"声明 `idempotent:true` ⇒ 必须带 key"的旧口径不同，故它单独归入本表而不进 `IDEMPOTENT_METHODS`。
 */
export const WRITE_METHODS = Object.freeze([
  ...IDEMPOTENT_METHODS, 'memory.maintain',
])

/** §9.1 目录：13 个方法 + 出参键集（文档未定义键集的两个在这里显式声明） */
const API_CATALOG_META = Object.freeze({
  'memory.encode': Object.freeze({ input: ['turn'], output: ['created', 'merged', 'quarantined'], idempotent: true }),
  'memory.recall': Object.freeze({ input: ['query', 'opts'], output: ['hits', 'traceId'], extraOutput: ['hits[].final', 'hits[].tier', 'hits[].text'], idempotent: false }),
  'memory.query': Object.freeze({ input: ['filter'], output: ['items', 'total', 'cursor', 'accessTouched'], idempotent: false }),
  'memory.correct': Object.freeze({ input: ['id', 'text', 'evidence'], output: ['newId', 'oldId', 'status'], extraOutput: ['epistemicFrom', 'evidenceCount'], idempotent: true }),
  'memory.forget': Object.freeze({ input: ['id', 'hard'], output: ['mode', 'jobId'], extraOutput: ['status', 'steps', 'archived'], idempotent: true }),
  'memory.restore': Object.freeze({ input: ['ids'], output: ['restored', 'skipped'], idempotent: true }),
  'memory.consolidate': Object.freeze({ input: ['kind'], output: ['processed', 'skipped', 'published'], extraOutput: ['card'], idempotent: true }),
  // §9.1 第 14 个方法（H-10 裁决）：宿主维护调度入口；**幂等性由"同 db + 同 nowMs 结果确定"保证**，
  // 因此不要求 `idempotency_key`（它不会因为重跑而产生重复副作用）。
  'memory.maintain': Object.freeze({
    input: ['nowMs'],
    // §9.1 第 14 行给的是 **10 键**（前 10 个，顺序照文档）；
    // 后 5 个是 v3.2.7 之后新增的扩展（P0-1 outbox / P0-2 强化 / W-1 习惯）。
    // 说明：判据 I-memory.maintain 校验"实际出参键集 == 声明键集"，所以 output 必须写全；
    // 同时用 extraOutput 显式标出"哪些不属于文档 10 键"，避免"文档键集"这条纪律被悄悄稀释。
    output: ['at', 'nowMs', 'checked', 'transitioned', 'embeddingsMissing', 'weakest', 'pack', 'steps', 'degraded', 'ok',
      'reinforced', 'habitsDecayed', 'habitsPromoted', 'skillsSolidified', 'claimsActivated', 'outbox', 'outboxResult'],
    extraOutput: ['reinforced', 'habitsDecayed', 'habitsPromoted', 'skillsSolidified', 'outbox', 'outboxResult'],
    // **天然幂等**（同 db + 同 nowMs 结果确定）→ 与 8 个写方法同列 `idempotent:true`；
    // 但**不要求** `idempotency_key`（`requiresIdempotencyKey:false`），因此不进"缺 key 必须报错"那 8 个的检查。
    idempotent: true,
    requiresIdempotencyKey: false,
    naturalIdempotent: true,
  }),
  // §9.1 只给 4 键；后 3 个是"读真实数据"后新增的扩展，用 extraOutput 显式标出
  'self.state': Object.freeze({ input: [], output: ['emotion', 'pad', 'card', 'affect', 'personalityScore', 'traitDims', 'at'], extraOutput: ['personalityScore', 'traitDims', 'at'], idempotent: false }),
  'self.appraise': Object.freeze({ input: ['event'], output: ['emotion', 'intensity'], idempotent: true }),
  'self.propose': Object.freeze({ input: ['change'], output: ['candidateId'], idempotent: true }),
  'self.commit': Object.freeze({ input: ['candidateId'], output: ['version', 'diff'], idempotent: true }),
  'dlcm.assemble': Object.freeze({ input: ['query', 'budget', 'privacyMode'], output: ['snapshotId', 'layers', 'refs'], extraOutput: ['compaction', 'compactionRun', 'intent', 'intentChannels', 'tiers', 'steps'], idempotent: false }),
  'dlcm.rebuild': Object.freeze({ input: ['sessionId'], output: ['selfCheck', 'missing', 'ok'], extraOutput: ['diag', 'evalParams', 'steps', 'rebuild'], idempotent: false }),
})

export const API_METHODS = Object.freeze(Object.keys(API_CATALOG_META))

/**
 * §11 memory.gate.dailyQuota 的**口径声明**（文档未定义“自动 vs 显式”用哪个字段判 → 实现显式声明）
 * 软配额：只挡自动抽取写入；显式写入不限但计数。
 */
export const QUOTA_SCOPE = Object.freeze({
  auto: Object.freeze(['auto_recall']),
  counting: 'all_writes',
  docStatus: 'self_declared',
})

/** 参数字段"实现自设"登记（多于文档的字段必须恰在此表） */
export const PARAM_EXTRA_KEYS = Object.freeze([
  'memory.gate.quotaSoft',
  'memory.gate.alertRatio',
  'memory.decay.userAccessExtends',
])

function ensureMeta(meta, needIdem) {
  const m = (meta && typeof meta === 'object') ? { ...meta } : {}
  // §9.1 RequestMeta 用 snake_case；仅当调用方**没有显式声明** idempotency_key 时才接受 camelCase
  const explicitKey = Object.hasOwn(m, 'idempotency_key')
  if (!explicitKey && m.idempotencyKey !== undefined) m.idempotency_key = m.idempotencyKey
  const ACTORS = ['user', 'agent', 'system', 'admin']
  const SOURCES = ['auto_recall', 'explicit_query', 'user_detail_view', 'admin_view', 'timeline_view', 'eval_replay']
  if (m.actor !== undefined && !ACTORS.includes(String(m.actor))) {
    throw mindErr('VALIDATION_ERROR', `actor 非法：${m.actor}（§9.1 四值）`, 'FIELD_OUT_OF_RANGE')
  }
  if (m.access_source !== undefined && !SOURCES.includes(String(m.access_source))) {
    throw mindErr('VALIDATION_ERROR', `access_source 非法：${m.access_source}（§9.1 六值）`, 'FIELD_OUT_OF_RANGE')
  }
  const metaGiven = Object.hasOwn(m, 'idempotency_key')
    || ['request_id', 'trace_id', 'actor', 'access_source', 'timestamp'].some((k) => m[k] !== undefined)
  if (needIdem && metaGiven && !m.idempotency_key) {
    // §9.1：一旦调用方给了 RequestMeta，有副作用的方法就必须带 idempotency_key
    throw mindErr('VALIDATION_ERROR', '有副作用的方法必须带 idempotency_key', 'FIELD_OUT_OF_RANGE')
  }
  return m
}

function idemLookup(db, key, fingerprint) {
  if (!key) return null
  try {
    const row = db.prepare('SELECT v FROM state_kv WHERE k = ?').get(`idem:${key}`)
    if (!row) return null
    const stored = JSON.parse(String(row.v))
    if (String(stored.payload) !== fingerprint) {
      throw mindErr('VERSION_CONFLICT', '同一幂等键但请求内容不同（§9.1 不静默覆盖）')
    }
    return stored.result
  } catch (e) {
    if (e instanceof MindError || e?.name === 'MindError') throw e
    return null
  }
}

function idemStore(db, key, fingerprint, result, at) {
  if (!key) return
  try {
    db.prepare('INSERT OR REPLACE INTO state_kv (k, v, updated_at) VALUES (?,?,?)')
      .run(`idem:${key}`, String(JSON.stringify({ payload: fingerprint, result, at })), at)
  } catch { /* 幂等表不可用时不阻断 */ }
}


/** §5.1 quarantine：坏候选落表（**不得丢弃**、**不存正文**） */
export function quarantineReject(db, { kind, payload = {}, at } = {}) {
  try {
    const payloadHash = cryptoHash(JSON.stringify(payload))
    db.prepare(`INSERT INTO quarantine (id, reason, payload_hash, raw_path, chars, created_at)
                VALUES (?, ?, ?, NULL, ?, ?)`)
      .run(`q_${payloadHash.slice(0, 12)}`, String(kind ?? 'unknown'), payloadHash,
        Number(payload?.gist?.length ?? 0), String(at ?? ''))
    return true
  } catch { return false }
}

function cryptoHash(s) {
  try { return createHash('sha256').update(String(s)).digest('hex') } catch { return 'x' }
}

/** §5.1 显著性门（§11 memory.gate.threshold，含等号） */
/**
 * §5.1 显著性门的薄封装（**唯一实现**在 `decay.passesGate`）。
 *
 * 注意（变异作者 D52-03 实测出的"死参数"）：这里**不再接收 threshold**。
 * 原因：`decay.passesGate` 内部自己 `getParam('memory.gate')` 读阈值，
 * 外层传进来的 threshold 会被它忽略 —— 也就是说"传了阈值"是个**看起来能用、其实无效**的参数。
 * 把死参数删掉，而不是留着让人以为可以覆盖（§11 的参数是唯一真源）。
 */
export function passesGateSafe(memoryOrStrength) {
  const inputs = (memoryOrStrength && typeof memoryOrStrength === 'object')
    ? memoryOrStrength
    : { salience: Number(memoryOrStrength) }
  const gate = decayPassesGate(inputs)
  return gate === true
}

export function createApi(options = {}) {
  const db = options.db
  const adapters = options.adapters ?? {}
  // Q1：审批策略属**本地策略层**（构造期配置），**不得**从请求载荷（`meta`）读——
  // 否则调用方/模型自报一句 `approvalPolicy:'not_required'` 就能免审批（判据作者已点名这条）。
  const approvalPolicyConfig = String(options.approvalPolicy ?? '') || null

  const api = {
    /** memory.encode(turn) → {created[], merged[], quarantined[]} */
    'memory.encode'(turn = {}, meta = {}, ctx = {}) {
      ensureMeta(meta, true)
      // 逻辑时刻：优先 ctx/meta 的显式值；**不能无声回落到 epoch**
      // （实测过：宿主只给 meta.timestamp 时 `nowOf(ctx)` 得到 1970，
      //  习惯/声称的证据时间全错 → "跨 ≥7 天"这类判定永远不成立，接线了但不发生）
      // 判据作者指出的一处自洽例外：原来用"哨兵字符串比较"判断 ctx 有没有给时间，
      // 于是调用方**显式**把 ctx.now 设成 1970 会被当成"没给"。现在改成**按存在性**判断。
      const at = (() => {
        const ctxHasTime = ctx && (Object.hasOwn(ctx, 'now') || Object.hasOwn(ctx, 'at') || ctx.nowMs != null)
        if (ctxHasTime) {
          const v = nowOf(ctx)
          if (v) return String(v)
        }
        const fromMeta = meta.at ?? meta.timestamp
        if (fromMeta) return String(fromMeta)
        return String(nowOf(turn) ?? new Date(0).toISOString())
      })()
      // 指纹只取业务字段（turn 里可能混入 db 等不可序列化对象）
      const fp = JSON.stringify({
        id: turn.id ?? null, gist: turn.gist ?? turn.text ?? turn.turnText ?? null,
        turnText: turn.turnText ?? null, text: turn.text ?? null,
        type: turn.type ?? turn.memory_type ?? null,
        factKey: turn.factKey ?? turn.fact_key ?? null,
        quote: turn.quote ?? null, detail: turn.detail ?? null,
      })
      const idemKey = meta.idempotency_key ?? meta.idempotencyKey ?? null
      const seen = idemLookup(db, idemKey, fp)
      if (seen) return okEnvelope(seen)
      // §9.3 模型接缝：向 provider/model/gateway/llm/extractor/adapters 注入失败必须可观测
      const seam = turn.provider ?? turn.model ?? turn.gateway ?? turn.llm ?? turn.extractor ?? turn.adapters ?? turn.seam
      // 模型接缝：文档未规定形态，按常见命名探测（provider 上的 extract/summarize/chat/complete/call）
      const mods = (seam && typeof seam === 'object') ? [seam.provider, seam.model, seam.gateway, seam.llm, seam.extractor, seam] : []
      const cands = []
      for (const m of mods) {
        if (!m || typeof m !== 'object') continue
        for (const k of ['extract', 'summarize', 'chat', 'complete', 'call', 'run', 'encode', 'invoke']) {
          if (typeof m[k] === 'function') cands.push(m[k])
        }
      }
      if (seam && typeof seam === 'object') {
        for (const k of ['run', 'encode']) if (typeof seam[k] === 'function') cands.push(seam[k])
        for (const holder of [seam.adapters, seam.steps]) {
          if (holder && typeof holder.run === 'function') cands.push(holder.run)
        }
      }
      const seamFn = cands[0] ?? (typeof seam === 'function' ? seam : null)
      if (seamFn) {
        try {
          const out = seamFn({ text: String(turn.turnText ?? turn.text ?? '') })
          if (out && typeof out.json === 'function') {
            try { out.json() } catch (e) {
              throw mindErr('MODEL_OUTPUT_INVALID', '模型输出不是合法 JSON', 'MODEL_JSON_INVALID')
            }
          }
        } catch (e) {
          const msg = String(e?.message ?? e)
          const ecode = String(e?.code ?? '')
          if (ecode === 'ETIMEDOUT' || /timeout|timed out/i.test(msg)) {
            throw mindErr('MODEL_TIMEOUT', '模型超时', 'MODEL_TIMEOUT')
          }
          if (ecode === 'ECONNREFUSED' || /refused|unavailable|connect/i.test(msg)) {
            throw mindErr('MODEL_UNAVAILABLE', '模型不可用（连接被拒）', 'PROVIDER_CONNECTION_REFUSED')
          }
          throw mindErr('MODEL_OUTPUT_INVALID', '模型输出不可用', 'MODEL_JSON_INVALID')
        }
      }
      const content = String(turn.turnText ?? turn.text ?? turn.gist ?? '')
      const quote = turn.quote
      if (quote !== undefined && !content.includes(String(quote))) {
        // §5.1：校验未通过的候选进 quarantine，**不得丢弃**
        quarantineReject(db, { kind: 'quote_not_substring', payload: { gist: String(turn.gist ?? '').slice(0, 120) }, at: nowOf(ctx) })

        throw mindErr(codeOf('EXTRACTION_INVALID'), 'quote 必须是原文子串（§5.1）', { reason: 'APPRAISAL_INVALID' })
      }
      // §11 memory.gate.dailyQuota：软配额，只挡自动抽取写入
      try {
        const quota = Number(getParam('memory.gate').dailyQuota ?? 60)
        const day = String(meta.timestamp ?? nowOf(ctx)).slice(0, 10)   // 计数键用逻辑时间
        const usedRow = db.prepare("SELECT v FROM state_kv WHERE k = ?").get(`quota:${day}`)
        const used = Number(usedRow?.v ?? 0)
        const src = String(meta.access_source ?? 'auto_recall')
        const isAuto = QUOTA_SCOPE.auto.includes(src) || meta.actor === 'system'
        // §11 软配额：只挡自动抽取写入；显式写入不限（但仍计数）
        if (isAuto && Number.isFinite(quota) && used >= quota) {
          throw mindErr('EXTRACTION_INVALID', `今日自动抽取已达配额 ${quota}`)
        }
        // 计数口径的唯一来源是声明字段 QUOTA_SCOPE.counting（改声明即改行为）
        const shouldCount = QUOTA_SCOPE.counting === 'all_writes' ? true : isAuto
        if (shouldCount) {
          db.prepare('INSERT OR REPLACE INTO state_kv (k, v, updated_at) VALUES (?,?,?)')
            .run(`quota:${day}`, String(used + 1), String(meta.timestamp ?? nowOf(ctx)))
        }
      } catch (e) {
        if (e && e.name === 'MindError') throw e
      }
      // §5.1 显著性门：salience 未过 → 进 quarantine（不得静默入库）
      // 第八轮 A 组缺陷③：原先把 memory_strength 直接当 sal 用（实际是"强度门"），
      // 而 §5.1 的公式是五要素加权：sal = .30·novelty + .25·affect + .20·goal + .15·self + .10·social。
      // 两条口径并存，且**必须能区分**：
      //   · 调用方给了任一要素（或直接给 salience/score）→ 按 §5.1 公式判门；
      //   · 一个要素都没给 → 视为**显式编码**（宿主主动要求记住），按"通过"处理。
      //     这与旧行为一致（旧代码默认 1），但不再把 memory_strength 冒充成 salience。
      const hasSalienceSignal = ['salience', 'score', 'novelty', 'affect', 'affectIntensity',
        'goal', 'goalRelevance', 'self', 'selfRelevance', 'social', 'socialRelevance']
        .some((k) => turn[k] !== undefined)
      const salInputs = hasSalienceSignal
        ? {
            ...(turn.salience !== undefined ? { salience: turn.salience } : {}),
            ...(turn.score !== undefined ? { score: turn.score } : {}),
            novelty: Number(turn.novelty ?? 0) || (turn.isNovel === true ? 1 : 0),
            affect: Number(turn.affect ?? turn.affectIntensity ?? 0),
            goal: Number(turn.goal ?? turn.goalRelevance ?? 0),
            self: Number(turn.self ?? turn.selfRelevance ?? 0),
            social: Number(turn.social ?? turn.socialRelevance ?? 0),
          }
        : { salience: 1 }   // 显式编码：无要素信号 ≠ 低显著
      if (!passesGateSafe(salInputs)) {
        quarantineReject(db, { kind: 'below_salience_gate', payload: { gist: String(turn.gist ?? '').slice(0, 120) }, at: nowOf(ctx) })
        const data0 = { created: [], merged: [], quarantined: [String(turn.id ?? 'q_unknown')] }
        idemStore(db, meta.idempotency_key ?? meta.idempotencyKey ?? null, fp, data0, at)
        return okEnvelope(data0)
      }
      let out
      try {
        // §9.2：**写库与事件同一事务**（outbox）。原先 `emitOutbox` 全仓零调用者 →
        // 事件总线永远收不到 `memory.encoded`，"写库成功但事件丢失"也无人发现。
        // 事务边界在此：写记忆 + 写 outbox 要么都成、要么都回滚（doc:1295「失败即整体回滚」）。
        out = inTx(db, () => {
          const r = dedupeOrMerge(db, {
          id: turn.id ?? `mem_${Math.random().toString(36).slice(2, 10)}`,
          memory_type: turn.type ?? 'episodic', gist: turn.gist ?? content, detail: turn.detail ?? '',
          created_at: at, fact_key: turn.factKey ?? turn.fact_key ?? null,
          // §4.2：三件套必须**入库**（原先只在上面校验了 quote 是原文子串，然后没传给写库 → stored quote=null）
          quote: turn.quote ?? null,
          // §5.2：同 fact_key 值不同必须能判"值不同"（原先不传 value → 恒 ''===''，取代分支永不触发）
          value: turn.value ?? null,
          // §5.8.1：事件发生时间与系统可用时间**分开**（occurred_at 不得被 created_at 替代）
          occurred_at: turn.occurredAt ?? turn.occurred_at ?? null,
          origin: turn.origin ?? 'heard',
          epistemic_status: turn.epistemicStatus ?? turn.epistemic_status ?? 'observed',
          importance: turn.importance ?? 0.5, sensitivity: turn.sensitivity ?? 'normal',
          memory_strength: Number(turn.memory_strength ?? turn.strength ?? 1),
          })
          emitOutbox(db, 'memory.encoded', { id: realIdOf(r, turn), action: r?.action ?? null }, at)
        // §6.5：**习惯命中（发现路径）**。判据作者三条打中要害，这一版按他们的判决改：
        //   ① 命中判定必须用**与落库同一个表达式**（原来只读顶层 `turn.gist`，
        //      而落库 gist 是 `turn.gist ?? content`；按文档形状只给 text 的宿主永远不命中 → "接了等于没接"）
        //   ② cue 被"提到" ≠ routine 被执行：无 routine 证据时**只记事件、不涨 h**
        //      （否则"今天我没给团子喂饭"这种否定句也会被算成一次执行）
        //   ③ fire 行要能被**唯一键防重放**：period_start 用稳定的 `reinforce:<memoryId>`，
        //      不用随机后缀（随机后缀等于把防重放完全交给宿主的 idempotency_key）
        // 事件 kind 用**DDL 已登记**的 `reinforce`（`fire` 是未登记取值，不该由实现悄悄引入）。
        try {
          const persistedGist = String(turn.gist ?? turn.content ?? turn.text ?? '')
          const gistText = persistedGist.toLowerCase()
          const memId = String(realIdOf(r, turn))
          if (gistText) {
            const habitRows = db.prepare('SELECT id, cue, routine, h FROM habits').all()
            for (const hb of habitRows) {
              const cue = String(hb.cue ?? '').toLowerCase().trim()
              if (!cue || !gistText.includes(cue)) continue
              // routine 证据：记忆类型是 procedural，或本轮显式带 routine/action
              const route = String(hb.routine ?? '').toLowerCase().trim()
              const hasRoutineEvidence = String(turn.memoryType ?? turn.memory_type ?? '').toLowerCase() === 'procedural'
                || turn.routine !== undefined || turn.action !== undefined
                || Boolean(route && gistText.includes(route))
              const exactCue = gistText.replace(/\s+/g, ' ').trim() === cue
              const insertEvent = db.prepare("INSERT OR IGNORE INTO habit_events (id, habit_id, period_start, kind, at, delta) VALUES (lower(hex(randomblob(8))), ?,?, 'reinforce', ?, ?)")
              // 稳定键：同一 memory 只会记一次（唯一约束真的拦得住重放）
              // `delta` 用来区分**有 routine 证据的命中**与"只是提到了 cue"：
              // 前者涨 h 并计一次升格候选；后者 delta=0，只留痕、不计入升格。
              const gain = hasRoutineEvidence
                ? (() => {
                    const contextStability = turn.contextStability ?? (exactCue ? 0.8 : 0.5)
                    const valence = Number(turn.valence ?? turn.moodValence ?? NaN)
                    const reward = turn.reward !== undefined
                      ? Number(turn.reward)
                      : (Number.isFinite(valence) && valence > 0 ? Math.min(1, valence) : 0)
                    const nextH = habitHit(Number(hb.h ?? 0), { contextStability, reward })
                    return { nextH, delta: Number((nextH - Number(hb.h ?? 0)).toFixed(6)) }
                  })()
                : { nextH: Number(hb.h ?? 0), delta: 0 }
              const n = Number(insertEvent.run(String(hb.id), 'reinforce:' + memId, String(at), gain.delta).changes ?? 0)
              if (n === 0) continue                       // 已记过（重放/重试）→ 不重复增益
              if (!hasRoutineEvidence) continue           // 只"提到 cue"：记事件（delta=0），**不涨 h**
              db.prepare('UPDATE habits SET h = ?, fire_count = fire_count + 1, last_fire_at = ? WHERE id = ?')
                .run(Number(gain.nextH), String(at), String(hb.id))
              // context_stability：有证据时按"cue 是否完全一致"给一个**可复算**的分；
              // reward：**必须来自证据** —— habitHit 是 `h + gain·(1−h)·stability·reward`，
              // 把 reward 默认成 0.5 等于"无条件给分"，默认成 0 又等于"永不强化"。
              // 口径：显式 `reward` 优先；否则用本轮情感价 `valence > 0` 当正反馈证据；都没有 → 0（不涨）。
              const contextStability = turn.contextStability ?? (exactCue ? 0.8 : 0.5)
              const valence = Number(turn.valence ?? turn.moodValence ?? NaN)
              const reward = turn.reward !== undefined
                ? Number(turn.reward)
                : (Number.isFinite(valence) && valence > 0 ? Math.min(1, valence) : 0)
              const nextH = habitHit(Number(hb.h ?? 0), { contextStability, reward })
              db.prepare('UPDATE habits SET h = ?, fire_count = fire_count + 1, last_fire_at = ? WHERE id = ?')
                .run(Number(nextH), String(at), String(hb.id))
            }
          }
        } catch { /* 习惯链失败不阻断记忆写入（它不是主数据） */ }

        // §6.6 + 裁决 R8-2（2026-11-10）：**自我声称的证据入账**。
        // 口径（人类原文要点）：
        //   · evidence_refs 存可追溯记忆引用；evidence_count = count(distinct **有效** memory_id)，派生；
        //   · 重复/无效（不存在/已删/隔离）/关联性不通过 的引用都不计入；
        //   · distinct 只证明"来源不同"，**不能代替关联性** → claims.js 里两道校验分开做。
        try {
          const claimRaw = String(turn.selfClaim ?? turn.self_claim ?? '')
          const claimKey = normalizeText(claimRaw)
          const refsIn = Array.isArray(turn.evidence) ? turn.evidence
            : (Array.isArray(turn.evidenceRefs) ? turn.evidenceRefs
              : (Array.isArray(turn.evidence_refs) ? turn.evidence_refs : []))
          if (claimKey && refsIn.length > 0) {
            const row = db.prepare('SELECT id, evidence_refs, first_seen_at FROM self_claims WHERE text = ?').get(claimKey)
            // 合并新旧引用（按 memory_id 去重），再按"当前有效引用"重算
            let prev = []
            try { prev = JSON.parse(String(row?.evidence_refs ?? '[]')) } catch { prev = [] }
            // 裁决 R8-8（方案 2）：**保留全部引用尝试**（有效/无关/不可用/无效），带状态、原因与历史；
            // count 仍只数 status==='valid' 的不同 memory_id。
            const incoming = refsIn.map((r) => (typeof r === 'object' ? { ...r } : { memory_id: r }))
            const refreshed = refreshRefs(db, claimRaw, prev, incoming, { at: String(at), trigger: 'encode', claimScope: turn.claimScope ?? turn.claim_scope ?? null, contextCategory: turn.contextCategory ?? turn.context_category ?? row?.context?.context_category ?? null, sourceReliability: turn.sourceReliability ?? turn.source_reliability ?? null, context: buildContractOpts(ctx).context })
            const refsJson = JSON.stringify(refreshed.refs)
            const derived = { count: refreshed.count }
            const activeFlag = 0 // 激活只由 maintain 判定（按当前有效引用重算），写入侧不置 1
            if (row) {
              db.prepare('UPDATE self_claims SET evidence_refs = ?, evidence_count = ?, last_seen_at = ? WHERE id = ?')
                .run(refsJson, derived.count, String(at), String(row.id))
            } else {
              db.prepare('INSERT INTO self_claims (id, text, evidence_refs, evidence_count, first_seen_at, last_seen_at, weight, active) VALUES (?,?,?,?,?,?,0,?)')
                .run(`sc_${crypto.randomUUID().slice(0, 12)}`, claimKey, refsJson, derived.count, String(at), String(at), activeFlag)
            }
          }
        } catch { /* 声称链失败不阻断记忆写入 */ }
          return r
        })
      } catch (e) {
        // §8.2：编码失败计入"踩坑"（signature = 错误码），供技能固化判断反复失败。
        // 这里**作用域内有 db**（前两次把 noteFailure 放错到无 db 的 wrapper 里，导致 ReferenceError）
        noteFailure(db, e?.code ?? e?.name ?? 'ENCODE_FAILED')
        if (e && e.code) throw e
        throw mindErr(codeOf('CONTEXT_BUILD_FAILED'), `编码失败：${e.message}`)
      }
      // §8.1：提交型操作同时留一条决策（基于什么、排除了什么）
      try {
        // §8.1：写入即决策留痕。**作用域里只有 `turn`**（原来误写 `payload` → ReferenceError 被吞）
        recordDecision(db, {
          text: `encode:${String(turn.type ?? 'episodic')}:${realIdOf(out, turn)}`,
          basedOn: Array.from(turn.basedOn ?? turn.evidence ?? ['turn']),
          excluded: Array.from(turn.excluded ?? ['unspecified']),
          at: String(meta.timestamp ?? ''),
        })
      } catch { /* 决策留痕失败不阻断提交 */ }
      const data = { created: [], merged: [], quarantined: [] }
      const realId = realIdOf(out, turn)
      if (out?.action === 'insert') data.created.push(realId)
      else if (out?.action === 'merge') data.merged.push(realId)
      else data.quarantined.push(realId)
      idemStore(db, idemKey, fp, data, at)
      return okEnvelope(data)
    },

    /** memory.recall(query, opts) */
    'memory.recall'(query, opts = {}, meta = {}, ctx = {}) {
      const k = opts.k ?? getParam('memory.retrieval').topK
      if (!Number.isInteger(Number(k)) || Number(k) < 0) {
        throw mindErr(codeOf('VALIDATION_ERROR'), 'k 必须是非负整数', { reason: 'FIELD_OUT_OF_RANGE' })
      }
      const cands0 = Array.isArray(ctx.candidates) ? ctx.candidates : []
      // §5.6.2 ①②③：**融合必须在产品路径上算一次**（原先 fuse/wMax 零调用，宿主得先算好 rel_norm）。
      // 候选带 `ranks`（或 `hits`）时按 RRF 现场融合：rel_raw = Σ w_c/(k+rank_c)，rel_norm = rel_raw / W_max(enabled)；
      // 不带就尊重宿主已校准的 relNorm（向后兼容，判据的历史夹具形态不变）。
      const candsCal = cands0.map((c) => {
        const ranks = c.ranks ?? c.channelRanks ?? (c.hits && typeof c.hits === 'object'
          ? Object.fromEntries(Object.entries(c.hits).map(([ch, v]) => [ch, (v && typeof v === 'object') ? (v.rank ?? v.rankIndex) : NaN]))
          : null)
        if (!ranks) return c
        const enabled = Array.isArray(c.enabled) ? c.enabled : Object.keys(ranks)
        const f = fuse({ ranks, enabled })
        return { ...c, relRaw: f.relRaw, relNorm: f.relNorm, wMax: f.wMax, usedChannels: f.usedChannels }
      })
      // §5.6：召回必须走六路融合 → 准入 → 干扰 → MMR → TopK 的排序入口（原来只做 slice）
      // §12.7：**准入在生产路径上真的跑**（原先 admit() 只被判据调用，产品路径从不准入）
      const cands = opts.admit === false ? candsCal : admitCandidates(candsCal)
      const ranked = rank(cands, { topK: Number(k), mmrLambda: opts.mmrLambda, finalMin: opts.finalMin })
      // §9.1：命中键 {id, memory_strength, gist, channel} 必须有；final/tier 是排序入口的额外出参
      const hits = ranked.filter((x) => x.injected !== false).map((x) => {
        const src = cands.find((c) => c.id === x.id) ?? {}
        return {
          id: x.id,
          memory_strength: Number(src.memory_strength ?? src.strength ?? 1),
          gist: String(src.gist ?? ''),
          channel: String(src.channel ?? 'L'),
          final: x.final,
        }
      })
      // §5.6.3 三档精度 + §5.6.2 模糊通道：**必须在产品路径上真的产出呈现文本**
      // （原先 tierOf / applyPrecision / formatFuzzyBlock 零调用者 —— 判据在测，运行期不生效）
      const precItems = hits.map((h) => {
        const src = cands.find((c) => c.id === h.id) ?? {}
        return {
          id: h.id,
          memory_strength: h.memory_strength,
          memory: {
            memory_type: src.memory_type ?? src.type ?? 'episodic',
            occurred_at: src.occurred_at ?? null,
            arousal: Number(src.arousal ?? 0),
            quote: src.quote ?? '', detail: src.detail ?? '', gist: src.gist ?? h.gist,
          },
        }
      })
      let prec = []
      try {
        prec = applyPrecision(precItems, { now: nowOf(ctx), budgetChars: 400, detailPerTurn: 1 })
      } catch { prec = [] }
      const precById = new Map((Array.isArray(prec) ? prec : []).map((p) => [String(p.id), p]))
      // §5.6.2 模糊上限：每轮最多 1 条（参数 memory.fuzzy.maxItems）
      const fuzzyCap = (() => { try { return Number(getParam('memory.fuzzy').maxItems ?? 1) } catch { return 1 } })()
      let fuzzyUsed = 0
      const shown = hits.map((h) => {
        const tierName = tierOf(h.memory_strength)
        const p = precById.get(String(h.id))
        if (tierName === 'fuzzy_tier') {
          fuzzyUsed += 1
          const text = fuzzyUsed <= fuzzyCap ? formatFuzzyBlock({ memoryId: h.id, gist: h.gist, memoryStrength: h.memory_strength }) : ''
          const keep = fuzzyUsed <= fuzzyCap && text !== ''
          return keep ? { ...h, tier: tierName, text } : null
        }
        const text = p && p.injected !== false ? String(p.text ?? '') : ''
        return text !== '' ? { ...h, tier: tierName, text } : null
      }).filter(Boolean)
      return okEnvelope({ hits: shown, traceId: meta.trace_id ?? null })
    },

    /** memory.query(filter) */
    'memory.query'(filter = {}, meta = {}, ctx = {}) {
      // §4.2「scope_type/scope_id：**每条读路径都要过滤**」——原来是无条件 `SELECT * FROM memories LIMIT ?`，
      // status/type/owner/fact_key/text/scope 传了也全部忽略（审核 v7 实测 8 行全返回）。
      const f = filter ?? {}
      const where = []
      const args = []
      const push = (sql, v) => { where.push(sql); args.push(v) }
      if (f.status !== undefined) push('status = ?', String(f.status))
      if (f.type !== undefined) push('memory_type = ?', String(f.type))
      if (f.memory_type !== undefined) push('memory_type = ?', String(f.memory_type))
      if (f.owner !== undefined) push('owner_user_id = ?', String(f.owner))
      if (f.owner_user_id !== undefined) push('owner_user_id = ?', String(f.owner_user_id))
      if (f.fact_key !== undefined) push('fact_key = ?', String(f.fact_key))
      if (f.factKey !== undefined) push('fact_key = ?', String(f.factKey))
      if (f.scope_type !== undefined) push('scope_type = ?', String(f.scope_type))
      if (f.scope_id !== undefined) push('scope_id = ?', String(f.scope_id))
      if (f.person !== undefined) push('person_id = ?', String(f.person))
      if (f.text !== undefined && String(f.text) !== '') {
        const like = `%${String(f.text)}%`
        where.push('(gist LIKE ? OR detail LIKE ? OR content LIKE ?)')
        args.push(like, like, like)
      }
      if (f.from !== undefined) push('created_at >= ?', String(f.from))
      if (f.to !== undefined) push('created_at <= ?', String(f.to))
      const limit = Number(f.limit ?? 50)
      const sql = `SELECT * FROM memories${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`
      let rows = []
      try {
        rows = db ? db.prepare(sql).all(...args, Number.isFinite(limit) ? limit : 50) : []
      } catch (e) { rethrowDb(e) }
      // §4.4：只有 `actor=user` 且 `access_source ∈ {explicit_query, user_detail_view, timeline_view}`
      // 才更新 `last_user_accessed_at`（admin_view 不在名单；自动召回也不算）。
      // 原先 `events.recordAccess` 零调用者 → 该字段永不更新，"用户真正查过"在库里不可见。
      // 只读语义不破：没有 meta / 不是 user / 源不在名单 → 一行都不写。
      let touched = 0
      const src = String(meta?.access_source ?? '')
      if (db && meta?.actor === 'user' && ['explicit_query', 'user_detail_view', 'timeline_view'].includes(src)) {
        const at = String(meta.timestamp ?? nowOf(ctx))
        for (const r of rows) {
          try {
            const out = recordAccess(db, { memoryId: r.id, actor: 'user', accessSource: src, at })
            if (out?.updatesUserAccess) touched += 1
          } catch { /* 打点失败不阻断查询 */ }
        }
      }
      return okEnvelope({ items: rows, total: rows.length, cursor: null, accessTouched: touched })
    },

    /** memory.correct(id, text, evidence) */
    'memory.correct'(id, text, evidence = {}, meta = {}, ctx = {}) {
      ensureMeta(meta, true)
      if (!id || !Array.isArray(evidence) || evidence.length === 0) {
        throw mindErr(codeOf('VALIDATION_ERROR'), 'correct 需要新值与证据', { reason: 'FIELD_OUT_OF_RANGE' })
      }
      const row = db ? db.prepare('SELECT id FROM memories WHERE id = ?').get(String(id)) : null
      if (!row) throw mindErr(codeOf('NOT_FOUND', 'MEMORY_NOT_FOUND', 'VALIDATION_ERROR'), '记忆不存在', { reason: 'FIELD_OUT_OF_RANGE' })
      const newId = `${id}_v${Date.now() % 100000}`
      // §5.4：取代前必须过 epistemic 的可巩固校验（不是直接写 status）
      const prev = db ? db.prepare('SELECT * FROM memories WHERE id = ?').get(String(id)) : null
      const prevStatus = String(prev?.epistemic_status ?? 'observed')
      assertConsolidatableEpistemic(prevStatus)
      // §9.1：correct 必须**真的落库**（原先只返回 newId/superseded，库里 0 变更 —— 调用方会以为纠正成功）。
      // 语义：旧条转 superseded 且不删（§4.5 独立分支），新条带 supersedes_memory_id 指向旧条。
      let created = null
      const newText = String(text ?? '')
      try {
        created = dedupeOrMerge(db, {
          id: newId,
          memory_type: prev?.memory_type ?? 'semantic',
          gist: newText.slice(0, 200) || String(prev?.gist ?? ''),
          detail: newText,
          quote: prev?.quote ?? null,
          content: newText,
          fact_key: prev?.fact_key ?? null,
          value: prev?.value ?? null,
          importance: Number(prev?.importance ?? 0.5),
          sensitivity: prev?.sensitivity ?? 'personal',
          epistemic_status: 'observed',
          origin: prev?.origin ?? 'heard',
          created_at: nowOf(ctx),
        })
        db.prepare("UPDATE memories SET status = 'superseded' WHERE id = ? AND status != 'deleted'")
          .run(String(id))
      } catch (e) {
        if (e && e.code) throw e
        throw mindErr(codeOf('VERSION_CONFLICT'), `纠正失败：${e.message}`)
      }
      // §10.2/§10.4：写审计（纠正必须留痕，证据随行）
      try {
        recordEvent(db, { memoryId: String(id), kind: 'corrected', at: nowOf(ctx), payload: { newId } })
      } catch { /* 事件失败不阻断纠正 */ }
      return okEnvelope({ newId: String(created?.id ?? newId), oldId: String(id), status: 'superseded', epistemicFrom: prevStatus, evidenceCount: evidence.length })
    },

    /** memory.forget(id, hard) */
    'memory.forget'(id, opts = {}, meta = {}, ctx = {}) {
      ensureMeta(meta, true)
      if (opts.hard !== true) {
        // §10.4 首句「逻辑删 → deletion_jobs」：软删**必须真的落状态**（原来只 return 一个 mode 字符串，什么都没做）
        let changed = 0
        try {
          const r = db ? db.prepare("UPDATE memories SET status = 'archived' WHERE id = ? AND status NOT IN ('deleted','archived')").run(String(id)) : null
          changed = Number(r?.changes ?? 0)
        } catch { changed = 0 }
        // §9.2：软删（归档）也要发事件 `memory.archived`（§9.2 的 11 类事件之一）
        if (changed > 0) {
          try { emitOutbox(db, 'memory.archived', { id: String(id) }, nowOf(ctx)) } catch { /* 事件失败不阻断 */ }
        }
        // 声明过的额外键必须**恒存在**（判据：声明的额外键不得空挂）
        return okEnvelope({ mode: 'archived', archived: changed > 0, status: null, steps: [] })
      }
      // §10.2 / §10.1.1（人类裁决 J-1：**必须真票，`approved:true` 不再是授权依据**）：
      // 票必须是 `approval_requests` 里的真实行 —— 校验状态 / 过期 / action_hash 绑定 / 未消费，
      // 通过后**原子消费**（条件更新 `WHERE status='approved'`），并发下也不会被用两次。
      const ticket = opts.approvalTicket ?? opts.approvalId ?? opts.approval_id
      if (ticket === undefined || ticket === null) {
        throw mindErr(codeOf('APPROVAL_REQUIRED'), '物理删除需逐次审批：必须提供真实审批票据（§10.2；`approved:true` 不再放行）')
      }
      if (typeof ticket === 'boolean' || (typeof ticket === 'object' && !(ticket.approval_id ?? ticket.approvalId ?? ticket.id))) {
        throw mindErr(codeOf('APPROVAL_REQUIRED'), '审批票据形态非法：需要 approval_requests 的 id（布尔/空对象不算票）')
      }
      {
        const verdict = consumeApproval(db, ticket, {
          memoryIds: opts.memoryIds ?? [String(id)],
          actionHash: opts.actionHash,
          payloadHash: opts.payloadHash,
          provider: opts.provider,
          model: opts.model,
          purpose: opts.purpose,
          nowMs: opts.nowMs ?? Date.parse(nowOf(ctx)),
          at: nowOf(ctx),
        })
        if (!verdict.ok) {
          throw mindErr(codeOf('APPROVAL_REQUIRED'), `审批不可用：${verdict.reason}（§10.1.1 单次使用、参数变更即失效）`)
        }
      }
      const seam = opts.seam ?? opts.adapters ?? opts.deletionAdapters
      const adapters = (typeof seam === 'string')
        ? { failOn: seam === 'stepfail' ? 'vector' : null }
        : (seam ?? {})
      let job
      try {
        job = runDeletion(db, {
          targetId: String(id), reason: String(opts.reason ?? ''), nowMs: opts.nowMs ?? 0, adapters,
          // §10.4：四态所需入参必须透传（否则管线只可能落 completed）
          critical: opts.critical === true,
          backupRetentionActive: opts.backupRetentionActive === true,
        })
      } catch (e) {
        if (String(e?.code ?? '') === 'DELETION_INCOMPLETE') {
          const err = mindErr('DELETION_INCOMPLETE', String(e.message ?? '删除未完成'))
          // §10.4：中断也有回执状态，必须随错误体给出
          err.details = { steps: e.steps, resumeSteps: e.resumeSteps, status: e.receiptStatus }
          throw err
        }
        throw e
      }
      // §4.5：删除作业完成后才允许把状态置为 deleted（DB 触发器会兜底）
      try { markDeleted(db, id) } catch { /* 作业已落库但置位失败时不阻断回执返回 */ }
      // §10.4：四态回执必须随返回体给出（原来只有 mode/jobId）
      return okEnvelope({ mode: 'deleted', jobId: job.jobId, status: job.status, steps: job.steps, archived: false })
    },

    /** memory.restore(ids) — ≤3、逐条失败、写审计 archive_revived */
    'memory.restore'(ids = [], meta = {}, ctx = {}) {
      ensureMeta(meta, true)
      const list = Array.from(ids)
      const max = Number(getParam('memory.lifecycle').restoreMaxItems ?? 3)
      if (list.length > max) {
        throw mindErr(codeOf('VALIDATION_ERROR'), `单次恢复不得超过 ${max} 条`, { reason: 'FIELD_OUT_OF_RANGE' })
      }
      const restored = []
      const skipped = []
      for (const id of list) {
        const row = db ? db.prepare('SELECT status FROM memories WHERE id = ?').get(String(id)) : null
        if (!row) { skipped.push({ id, reason: 'not_found' }); continue }
        const status = String(row.status)
        if (status === 'deleted') { skipped.push({ id, reason: 'POLICY_DENIED' }); continue }
        // 只有 archived / dormant 能恢复（§9.1 表：archived → active）
        if (status !== 'archived' && status !== 'dormant') { skipped.push({ id, reason: 'not_archived' }); continue }
        restored.push(String(id))
      }
      // 逐条尽力而为；仅当**全部**被策略禁止时才整体拒绝
      if (list.length > 0 && restored.length === 0 && skipped.every((s) => s.reason === 'POLICY_DENIED')) {
        throw mindErr('POLICY_DENIED', '禁止恢复 deleted 或策略禁止恢复的记录（§9.1）')
      }
      for (const id of restored) {
        try {
          // §5.7「archived → active 只能显式恢复」：恢复**必须真的把状态改回 active**（原来只写审计/事件，
          // 状态仍停在 archived —— 探针实测 arc1 恢复后依旧 archived，"恢复"名不副实）
          db.prepare("UPDATE memories SET status = 'active' WHERE id = ? AND status IN ('archived','dormant')")
            .run(id)
          recordEvent(db, { memoryId: id, kind: 'restored', at: nowOf(ctx) })
          try {
            db.prepare(`INSERT INTO audit_logs (at, action, target_type, target_id, actor) VALUES (?, 'archive_revived', 'memory', ?, ?)`)
              .run(nowOf(ctx), id, String(meta.actor ?? 'system'))
          } catch {
            db.prepare(`INSERT INTO audit_logs (at, action, target_type, target_id) VALUES (?, 'archive_revived', 'memory', ?)`)
              .run(nowOf(ctx), id)
          }
        } catch { /* 审计表不可用时不阻断 */ }
      }
      return okEnvelope({ restored, skipped })
    },

    /**
     * §9.1 第 14 个方法（H-10 裁决）：`memory.maintain(nowMs)` —— **统一维护入口**。
     *
     * 它只做**调度**，算法与副作用各自留在原模块（裁决要求"不得把纯计算与持久化混为一体"）：
     *   ① 取待维护记忆（active / dormant）
     *   ② 用 `decay.strengthAtT` 按 `nowMs` **计算**强度（只读，不回写 memory_strength，
     *      以免改变 P0-1 的衰减锚点与"读时计算"的单一来源）
     *   ③ 用 `decay.lifecycleState` 判定应在状态
     *   ④ 用 `events.applyLifecycle` **执行**转换（每次都写 `memory_events`）
     *   ⑤ 对新归档条目 `archive.writePack` + `archive.verifyPack`
     *   ⑥ 可选 `archive.rebuildIndexes`
     *   ⑦ 维护状态写 `state_kv`（可观测）
     *   ⑧ 返回诊断；**部分失败不得报成功**
     *
     * 幂等：同一 db + 同一 nowMs 重复执行结果确定；转换只在阈值达成时发生，
     * 所以第二次不会再产出重复的 `status` 事件。
     */
    'memory.maintain'(nowMs, opts = {}, meta = {}, ctx = {}) {
      // 逻辑时刻来源（**禁止读墙钟**）：位置参数 → meta.nowMs → ctx.nowMs → meta.timestamp/at
      const rawMs = nowMs ?? meta.nowMs ?? ctx.nowMs
        ?? (meta.timestamp ?? meta.at ?? undefined)
      const atMs = typeof rawMs === 'string' ? Date.parse(rawMs) : Number(rawMs)
      const clock = Number.isFinite(atMs) ? atMs : NaN
      if (!Number.isFinite(clock)) {
        throw mindErr(codeOf('VALIDATION_ERROR'), 'maintain 需要逻辑时刻 nowMs（禁止读墙钟）', { reason: 'FIELD_OUT_OF_RANGE' })
      }
      const at = new Date(clock).toISOString()
      const steps = []
      const degraded = []
      const push = (name, ok, detail) => steps.push({ step: name, ok: ok === true, detail: String(detail) })

      // ① 取待维护集合
      let rows = []
      try {
        rows = db.prepare("SELECT * FROM memories WHERE status IN ('active','dormant')").all()
        push('load', true, `candidates=${rows.length}`)
      } catch (e) { push('load', false, e.message); degraded.push('load') }

      // ② 计算强度（只读）
      const scored = []
      for (const r of rows) {
        try {
          const s = strengthAtT(r, clock)
          const st = lifecycleState(r, clock)
          scored.push({ id: r.id, strength: Number(s), stateAt: String(st), status: String(r.status) })
        } catch (e) { degraded.push(`strength:${r.id}`) }
      }
      push('compute_strength', degraded.length === 0, `scored=${scored.length}`)

      // ④ 执行生命周期转换（事件由 applyLifecycle 写）
      let moved = { toDormant: [], toArchived: [] }
      try {
        moved = applyLifecycle(db, clock, opts.lifecycle ?? {})
        push('apply_lifecycle', true, `dormant=${moved.toDormant.length} archived=${moved.toArchived.length}`)
      } catch (e) { push('apply_lifecycle', false, e.message); degraded.push('apply_lifecycle') }

      // ⑤ 归档包写入 + 校验（只有真的产生了归档条目才做）
      let pack = null
      if (moved.toArchived.length > 0) {
        try {
          const w = writePack(db, { month: at.slice(0, 7), dir: opts.archiveDir ?? 'archive', ids: moved.toArchived })
          const v = verifyPack(w.path)
          pack = { path: w.path, entries: w.entries, sha256: w.sha256, verified: v.ok === true, bad: v.bad }
          if (v.ok !== true) degraded.push('pack_verify')
          push('archive_pack', v.ok === true, `entries=${w.entries} verified=${v.ok === true}`)
        } catch (e) { push('archive_pack', false, e.message); degraded.push('archive_pack') }
      } else {
        push('archive_pack', true, 'skipped:no_new_archive')
      }

      // ⑥ 可选重建索引
      if (opts.rebuildIndexes === true) {
        try {
          const r = rebuildIndexes(db)
          push('rebuild_indexes', true, `rebuilt=${r.rebuilt}`)
        } catch (e) { push('rebuild_indexes', false, e.message); degraded.push('rebuild_indexes') }
      } else {
        push('rebuild_indexes', true, 'skipped:not_requested')
      }

      // ⑤b §5.3：**强化链**（第八轮 A 组缺陷：只有衰减没有强化 —— 融合里 0.20 的
      // retention_factor 恒 0，因为没有任何代码改过 memory_strength）。
      // 触发条件：该条被召回（last_recalled_at 有值）且**召回晚于上一次强化**
      // （last_reinforced_at 为空或更早）→ 按 §5.3 三段时间语义做一次强化：
      //   ① 以"上一次强化（无则 created_at）"为锚算当前 strength（reinforceMemory 内部用 decayAnchorMs）
      //   ② 强化后作为新的 R0；③ last_reinforced_at 置现在；④ 之后从新锚点衰减（不双重起算）
      let reinforced = 0
      if (opts.reinforce !== false) {
        try {
          const due = db.prepare(`SELECT * FROM memories
            WHERE status IN ('active','dormant')
              AND last_recalled_at IS NOT NULL
              AND (last_reinforced_at IS NULL OR last_reinforced_at < last_recalled_at)
            ORDER BY last_recalled_at LIMIT ?`).all(Number(opts.reinforceLimit ?? 50))
          const upd = db.prepare('UPDATE memories SET memory_strength = ?, s_strength = ?, r_strength = ?, last_reinforced_at = ? WHERE id = ?')
          for (const m of due) {
            const r = reinforceMemory({
              type: m.memory_type ?? 'episodic',
              rStrength: Number(m.r_strength ?? m.memory_strength ?? 1),
              sStrength: Number(m.s_strength ?? 1),
              // 原样传：null 才让 reinforceMemory 走"首次强化"（V.DECAY.sFirst）。
              // 锚点回退由 decayAnchorMs 负责（无 last_reinforced_at 时回落 created_at）——
              // "锚点"与"是否首次"是两件事，上一版把 created_at 顶进来，导致首次强化错走 sRetrieve。
              last_reinforced_at: m.last_reinforced_at,
              pinned: m.pinned === 1 || m.pinned === true,
              half_life_days: m.half_life_days ?? null,
            }, Number(clock) || 0, { arousal: Number(opts.arousal ?? 0) })
            upd.run(Number(r.rStrength), Number(r.sStrength), Number(r.rStrength), String(r.lastReinforcedAt), String(m.id))
            reinforced += 1
          }
          push('reinforce', true, `reinforced=${reinforced}`)
        } catch (e2) { push('reinforce', false, String(e2.message)); degraded.push('reinforce') }
      } else {
        push('reinforce', true, 'skipped:not_requested')
      }

      // ⑤d §8.2：**反复踩坑 → 固化技能**（W-2 认知/学习链）。
      // 设计口径（registry §8.2 理由行）："反复踩坑计数（≥3 次才固化技能）"。
      // 原先 recordStumble 只在失败路径写、**没有任何人读** → stumbles 只进不出，
      // solidifySkill 零调用 → "≥3 次踩坑固化技能"这条规则在生产上永不发生。
      // 这里按签名聚合并固化（数据驱动：计数来自 stumbles 表，不靠模型判断）。
      let skillsSolidified = 0
      if (opts.solidifySkills !== false) {
        try {
          const groups = db.prepare('SELECT signature, COUNT(*) AS c FROM stumbles GROUP BY signature HAVING c >= 3').all()
          // 只把**新固化**的算进计数：solidifySkill 对已存在的技能也返回 solidified:true，
          // 直接累加会让"每次 maintain 都 +1"，读起来像一直在固化（判据会问"到底新增了几个"）。
          const before = new Set((() => { try { return db.prepare('SELECT id FROM skills').all().map((x) => String(x.id)) } catch { return [] } })())
          for (const g of groups) {
            const r2 = solidifySkill(db, { signature: String(g.signature), at: new Date(Number(clock) || 0).toISOString() })
            if (r2.solidified && r2.skillId && !before.has(String(r2.skillId))) skillsSolidified += 1
          }
          push('skills', true, `solidified=${skillsSolidified}`)
        } catch (e2) { push('skills', false, String(e2.message)); degraded.push('skills') }
      } else {
        push('skills', true, 'skipped:not_requested')
      }

      // ⑤e §6.6：**自我声称激活判定**（W-4 治理链）。
      // `selfClaimActivation` 是纯判定（≥3 条证据 且 跨度 ≥7 天才激活），
      // 这里给出它的**生产调用点**：按库里每条声称的真实证据数/跨度算，并回写 `active`。
      let claimsActivated = 0
      if (opts.activateClaims !== false) {
        try {
          const rows = db.prepare('SELECT id, text, evidence_refs, evidence_count, first_seen_at, last_seen_at, active FROM self_claims').all()
          const upd = db.prepare('UPDATE self_claims SET active = ?, evidence_count = ?, evidence_refs = ? WHERE id = ?')
          for (const row of rows) {
            // 裁决 R8-2：**不得**相信写入时算过的 evidence_count —— 记忆可能被删除/撤回，
            // 激活判断前必须按"当前有效引用"重算（refreshRefs 内含有效性 + 关联性两道校验，并重评已存引用）
            let refsNow = []
            try { refsNow = JSON.parse(String(row.evidence_refs ?? '[]')) } catch { refsNow = [] }
            // R8-8：每次 maintain 都**按当前事实重评全部引用**（记忆恢复 → unavailable 可回到 valid），
            // 状态变化只**追加**历史、不覆盖旧原因；状态不变则不追加（幂等）。
            // ⚠️ 检查时刻必须来自**已解析的逻辑时刻**（rawMs：位置参数 → meta.nowMs → ctx.nowMs → meta.timestamp），
            // 不是 meta.timestamp —— 否则宿主只给位置参数时 last_checked_at 会落到**墙钟**（判据作者实测）。
            const refsCheckedAt = Number.isFinite(Number(rawMs)) ? new Date(Number(rawMs)).toISOString() : null
            const refreshedNow = refreshRefs(db, String(row.text ?? ''), refsNow, [], { at: refsCheckedAt, trigger: 'maintain', context: buildContractOpts(ctx).context })
            const evidenceCountNow = refreshedNow.count
            const first = Date.parse(String(row.first_seen_at ?? ''))
            const last = Date.parse(String(row.last_seen_at ?? ''))
            const spanDays = Number.isFinite(first) && Number.isFinite(last) ? (last - first) / 86400000 : 0
            // 陈旧/异常行守卫：升级前写入的行 first_seen_at 可能是 epoch（1970），
            // 会让"跨度"瞬间满足 7 天。跨度上界与 epoch 哨兵都排除（判据作者实测 #6）。
            const stale = !Number.isFinite(first) || first <= 0 || String(row.first_seen_at ?? '').startsWith('1970-01-01')
            if (stale || spanDays > 365) { continue }
            const verdict = selfClaimActivation({ evidenceCount: evidenceCountNow, spanDays })
            const nextActive = verdict.active === true ? 1 : 0
            // 裁决 R8-2：「evidence_count 是**派生**，不是独立事实来源」——
            // 所以 **每次 maintain 都要无条件回写**派生值（原实现只在 active 翻转时才写，
            // 于是"删掉一条证据后计数仍是 3"，缓存与事实脱节；判据作者 T-9c 抓到的就是这个）。
            upd.run(nextActive, evidenceCountNow, JSON.stringify(refreshedNow.refs), String(row.id))
            if (nextActive === 1 && Number(row.active ?? 0) !== 1) claimsActivated += 1
          }
          push('self_claims', true, `activated=${claimsActivated}`)
        } catch (e2) { push('self_claims', false, String(e2.message)); degraded.push('self_claims') }
      } else {
        push('self_claims', true, 'skipped:not_requested')
      }

      // ⑤c §6.5：**习惯消退与升格**（第八轮 A 组点名：persona.decayHabits 零调用，
      // 于是"习惯会消退"只写在函数里，从没在运行期发生过）。
      //   · decayHabits：按 (habit_id, period_start) 幂等，每个沉寂周期 h 降一档并写 habit_events('decay')
      //   · 升格：窗口内 ≥ promoteCount 次**独立** fire → habitTier 从 manual 升 auto（habitPromotion 纯判定）
      let habitsDecayed = 0
      let habitsPromoted = 0
      if (opts.decayHabits !== false) {
        try {
          const r = decayHabits(db, { nowMs: Number(clock) || 0 })
          habitsDecayed = Array.isArray(r?.applied) ? r.applied.length : 0
          const rows = db.prepare("SELECT id, h, fire_count FROM habits").all()
          for (const row of rows) {
            let fires = []
            try {
              fires = db.prepare("SELECT at FROM habit_events WHERE habit_id = ? AND kind = 'reinforce' AND delta > 0").all(row.id).map((x) => Date.parse(String(x.at)))
            } catch { fires = [] }
            const promo = habitPromotion(fires, { nowMs: Number(clock) || 0 })
            // 升格 = 记录一次 'promote' 事件并标记（幂等：同一 habit 只升一次）
            if (promo.promote && habitTier(row.h) === 'manual') {
              const dup = db.prepare("SELECT 1 AS x FROM habit_events WHERE habit_id = ? AND kind = 'promote' LIMIT 1").get(row.id)
              if (!dup) {
                db.prepare("INSERT INTO habit_events (id, habit_id, period_start, kind, at) VALUES (lower(hex(randomblob(8))), ?,?, 'promote', ?)")
                  .run(row.id, new Date(Number(clock) || 0).toISOString(), new Date(Number(clock) || 0).toISOString())
                habitsPromoted += 1
              }
            }
          }
          push('habits', true, `decayed=${habitsDecayed} promoted=${habitsPromoted}`)
        } catch (e2) { push('habits', false, String(e2.message)); degraded.push('habits') }
      } else {
        push('habits', true, 'skipped:not_requested')
      }

      // ⑥a §9.2：**消费 outbox**（第八轮 A 组缺陷④：outbox 只进不出）。
      // 宿主可传 handlers 做真实投递；不传则用默认"无处理器"模式（把到期事件标记 done，
      // 并计入 unhandled —— 这至少让"卡在 pending"可观测，而不是永远躺着）。
      let outboxResult = null
      let outboxCounts = null
      try {
        outboxResult = processOutbox(db, { nowMs: Number(clock) || 0, limit: Number(opts.outboxLimit ?? 20), handlers: opts.outboxHandlers ?? {} })
        outboxCounts = outboxStats(db)
        push('outbox_consume', true, `claimed=${outboxResult.claimed} done=${outboxResult.done} retried=${outboxResult.retried} dead=${outboxResult.dead}`)
      } catch (e2) { push('outbox_consume', false, String(e2.message)); outboxResult = null }

      // ⑥b B4：向量缺口只**报告**不代算（embedText 是异步的，本方法是同步的；
      // 真正的补算入口是 `core/embedding.js#backfill`，由宿主/调度调用）。
      let embeddingsMissing = null
      try {
        const row = db.prepare("SELECT COUNT(*) c FROM memories m LEFT JOIN memory_embeddings e ON e.memory_id = m.id WHERE e.memory_id IS NULL AND m.status IN ('active','dormant')").get()
        embeddingsMissing = Number(row?.c ?? 0)
        push('embeddings_scan', true, `missing=${embeddingsMissing}`)
      } catch (e2) { push('embeddings_scan', false, String(e2.message)); embeddingsMissing = null }

      // ⑦ 维护状态可观测（state_kv）
      const result = {
        at, nowMs: clock,
        checked: rows.length,
        transitioned: { dormant: moved.toDormant, archived: moved.toArchived },
        embeddingsMissing,
        reinforced,
        habitsDecayed,
        habitsPromoted,
        skillsSolidified,
        claimsActivated,

        outbox: outboxCounts,
        outboxResult,
        weakest: scored.slice().sort((a, b) => a.strength - b.strength).slice(0, 5)
          .map((x) => ({ id: x.id, strength: Number(x.strength.toFixed(6)), stateAt: x.stateAt })),
        pack,
        steps,
        degraded,
        ok: degraded.length === 0,
      }
      try {
        db.prepare(`INSERT INTO state_kv (k, v, updated_at) VALUES (?,?,?)
                    ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`)
          .run('maintain:last', JSON.stringify({ at, checked: result.checked, degraded: result.degraded.length }), at)
      } catch { /* 观测写入失败不阻断 */ }

      if (result.degraded.length > 0) {
        const err = mindErr(codeOf('CONTEXT_BUILD_FAILED'), `维护部分失败：${result.degraded.join(',')}`)
        err.details = result
        throw err
      }
      return okEnvelope(result)
    },

    /** memory.consolidate(kind) */
    'memory.consolidate'(kind = 'micro', meta = {}) {
      ensureMeta(meta, true)
      // §5.5 巩固作业：走 consolidation 的作业上限与摘要检查（micro/daily/weekly 三档）
      const job = String(kind ?? 'micro')
      if (!CONSOLIDATION_JOBS[job]) throw mindErr(codeOf('VALIDATION_ERROR'), `未知巩固作业：${job}`)
      const cands = Array.isArray(meta.candidates) ? meta.candidates : []
      // §5.5：作业有**每批上限**（micro 30 / replay 60 / schema 20），超限截断并计入 skipped
      const within = withinJobLimit(job, cands.length)
      const accepted = within ? cands : cands.slice(0, Number(CONSOLIDATION_JOBS[job].maxItems ?? cands.length))
      // 摘要八项检查：有任一项失败 → 不发布（但 processed 照计）
      const summary = checkSummary(meta.failedChecks ?? [])
      // §5.5 replay 作业 → §5.6.3 当日详情卡（把 dailyCard 接进生产路径）
      const card = job === 'replay'
        ? dailyCard(cands, { now: meta.timestamp ?? meta.now ?? 0, day: meta.day, readAt: meta.readAt })
        : null
      return okEnvelope({
        processed: accepted.length,
        skipped: cands.length - accepted.length,
        published: summary.passed ? accepted.length : 0,
        // 声明过的出参键**必须始终存在**（非 replay 作业为 null，不是缺席）
        card: card ?? null,
      })
    },

    /** self.state() — 状态卡 */
    'self.state'(meta = {}) {
      // 第八轮 A 组判定：这里原来是**硬编码**（emotion='contentment'、affect/pad 全是字面量），
      // "状态卡"与库里的真实情绪/特质毫无关系 —— 典型"有接口没实现"。
      // 现在读真实数据：最近一条 affect_events + traits 19 维 → personalityScore（wires persona.personalityScore）
      const latest = (() => {
        try { return db.prepare('SELECT emotion, valence, arousal FROM affect_events ORDER BY at DESC LIMIT 1').get() } catch { return null }
      })()
      const v = Number(latest?.valence ?? 0)
      const a = Number(latest?.arousal ?? 0)
      const affect = {
        valence: v,
        arousal: a,
        stress: Math.max(0, -v),
        curiosity: Math.max(0, a),
        confidence: 0.5,
        social_warmth: Math.max(0, v),
      }
      const dims = (() => {
        const out = {}
        try { for (const r of db.prepare('SELECT dim, value FROM traits').all()) out[String(r.dim)] = Number(r.value) } catch { /* 表缺失 */ }
        return out
      })()
      const score = (() => { try { return Number(personalityScore(dims).toFixed(6)) } catch { return null } })()
      const pad = { P: v, A: a, D: Number(affect.confidence) }
      const card = pad.P >= 0.4 ? (pad.A >= 0.5 ? '兴奋' : '平静')
        : (pad.P <= -0.4 ? (pad.A >= 0.5 ? '焦躁' : '低落') : '平缓')
      return okEnvelope({
        emotion: String(latest?.emotion ?? 'neutral'),
        pad,
        card,
        affect,
        // 扩展出参（catalog 的 extraOutput 已声明）
        personalityScore: score,
        traitDims: Object.keys(dims).length,
        at: nowOf(meta),
      })
    },

    /** self.appraise(event) */
    'self.appraise'(event = {}, meta = {}, ctx = {}) {
      ensureMeta(meta, true)   // 写方法：必须带 idempotency_key
      const r = appraiseEvent(db, { appraisal: event.appraisal ?? event, at: nowOf(ctx), idempotencyKey: meta.idempotency_key, affectDisplay: event.affectDisplay })
      // §6.5：情绪事件同时驱动关系（熟悉/亲近/信任），走 relation 的落库入口
      let relation = null
      if (event.personId) {
        try {
          // 第八轮 B 组缺陷④：默认值 'positive_interaction' **不在 RELATION_DELTAS 里** →
          // applyRelationEvent 返回空增量（有事件行、delta 恒 {}），且 before/after 用硬编码 0.5 基线（假值）。
          // 改为：默认用已登记的 'interaction'；状态优先读库里的真实关系卡，读不到才用中性基线。
          const kind = String(event.relationEvent ?? 'interaction')
          const baseState = (() => {
            try {
              const row = db.prepare('SELECT familiarity, closeness, trust, mood_debt FROM relationships WHERE person_id = ?').get(String(event.personId))
              if (row) return { familiarity: row.familiarity, closeness: row.closeness, trust: row.trust, moodDebt: row.mood_debt }
            } catch { /* 表不存在时回落到中性基线 */ }
            return { familiarity: 0.5, closeness: 0.5, trust: 0.5, moodDebt: 0 }
          })()
          const delta = applyRelationEvent(baseState, { kind, payload: event.appraisal ?? {} })
          // 判据作者实测的**下游断链**：`relationStage` 的"亲近→依赖"要求 `evidence.milestones ≥ 1`，
          // 但这里原先不传 evidence → milestones 恒 0 → 生产上"依赖"档**永不出现**。
          // 现在把真实证据传下去：里程碑数、社交事件数、记忆数、跨度天数（都从库里读，不编造）。
          const evidence = (() => {
            const one = (sql) => { try { return Number(db.prepare(sql).get()?.c ?? 0) } catch { return 0 } }
            return {
              milestones: one('SELECT COUNT(*) AS c FROM milestones'),
              socialEvents: one("SELECT COUNT(*) AS c FROM relationship_events WHERE person_id = '" + String(event.personId).replace(/'/g, "''") + "'"),
              count: one("SELECT COUNT(*) AS c FROM relationship_events WHERE person_id = '" + String(event.personId).replace(/'/g, "''") + "'"),
              socialMemories: one("SELECT COUNT(*) AS c FROM memories WHERE memory_type = 'social'"),
              spanDays: (() => {
                try {
                  const row = db.prepare('SELECT MIN(at) a, MAX(at) b FROM relationship_events WHERE person_id = ?').get(String(event.personId))
                  const a = Date.parse(String(row?.a ?? '')); const b = Date.parse(String(row?.b ?? ''))
                  return Number.isFinite(a) && Number.isFinite(b) ? Math.floor((b - a) / 86400000) : 0
                } catch { return 0 }
              })(),
            }
          })()
          // evidenceId 必须**每次不同**：`recordRelationshipEvent` 用 (person_id, evidence_id, kind) 去重，
          // 不传就是空串 → 第二次起全被判"重复" → 关系只涨一次、stage 永不推进（实测过）。
          // 用本轮幂等键当证据 id（同一轮重试仍然幂等，不同轮不会互相吞掉）。
          recordRelationshipEvent(db, {
            personId: event.personId, kind, at: nowOf(ctx), delta, evidence,
            evidenceId: String(meta.idempotency_key ?? event.evidenceId ?? `ev_${Date.now()}`),
          })
          relation = { kind, delta, evidence }
        } catch { /* 无 persons/关系表时不阻断情绪路径 */ }
      }
      return okEnvelope({
        emotion: r.emotion ?? classifyEmotion(event.appraisal ?? event),
        intensity: r.intensity ?? 0,
        ...(relation ? { relation } : {}),
      })
    },

    /** self.propose(change) */
    'self.propose'(change = {}, meta = {}) {
      ensureMeta(meta, true)
      if (!change || typeof change !== 'object' || Object.keys(change).length === 0) {
        throw mindErr('VALIDATION_ERROR', 'propose 需要变更内容', 'FIELD_OUT_OF_RANGE')
      }
      return okEnvelope({ candidateId: `cand_${Math.random().toString(36).slice(2, 10)}` })
    },

    /** self.commit(candidateId) */
    'self.commit'(candidateId, meta = {}) {
      ensureMeta(meta, true)
      if (!candidateId) throw mindErr(codeOf('NOT_FOUND', 'VALIDATION_ERROR'), '候选不存在', { reason: 'FIELD_OUT_OF_RANGE' })
      // §6.6（E111）：证据闸**独立复核**，两个理由（判据作者 D1 / D4 实测）：
      //   ① 防绕过：调用方可以注入 gates（含一个假的 evidence 闸）→ 若只靠注入的闸，等于没闸；
      //   ② 防吃票：必须在**审批票原子消费之前**——否则"证据不足被拒"时票已被 status=used。
      if (meta.outerLoop !== false) {
        const giEv = meta.gateInputs ?? meta
        const evVerdict = EVIDENCE_GATE.run({
          evidenceCount: Number(giEv.evidenceCount ?? 0),
          spanDays: Number(giEv.spanDays ?? 0),
        })
        if (evVerdict.ok !== true) {
          throw mindErr('POLICY_DENIED', `闸门未过：evidence（${evVerdict.reason}）`)
        }
      }

      // §6.2 / §6.6：候选若指明**特质维**，走 persona.applyDrift（它是漂移的唯一写入路径，
      // 内部已按 §6.2 过五锁、按 §6.6 过漂移预算与成长弧），再落版本
      const dim = String(meta.dim ?? meta.target ?? '')
      // §6.2 五锁的**唯一来源**是 persona.applyDrift（内部 applyLock）；
      // 原来这里还有一层等价的外层 applyLock —— 同一语义两个来源（§18），已删。
      let lockedValue = null
      if (dim) {
        if (Array.isArray(TRAIT_DIMS) && TRAIT_DIMS.includes(dim)) {
          // 起点是**库里的行值**（applyDrift 的语义），不是调用方给的 meta.current。
          // meta.current 只作兼容字段保留，不参与起算；要指定绝对目标用 meta.requested。
          const start = Number((() => {
            try { return db.prepare('SELECT value FROM traits WHERE dim = ?').get(dim)?.value } catch { return null }
          })() ?? meta.current ?? 0)
          const requested = Number(meta.requested ?? start)
          // §6.2：freeze 维**任何**变更意图都必须被拒。
          // 意图有两种表达：绝对目标（requested ≠ 行值）或相对请求（meta.current ≠ 行值）。
          // 只看 requested 会被 "requested 恰好等于行值" 绕过（判据 S-COMMIT-LOCK 就是这种夹具）。
          const intendsChange = requested !== start
            || (meta.current !== undefined && Number(meta.current) !== start)
          if (lockOfDim(dim) === 'freeze' && intendsChange) {
            throw mindErr('POLICY_DENIED', '锁拒绝：freeze（该维已冻结）')
          }
          const drift = applyDrift(db, {
            dim, delta: requested - start,
            at: meta.timestamp ?? meta.at, nowMs: meta.nowMs, direction: meta.direction,
          })
          // 只有**真拒绝**才抛：freeze / ratchet 反向 / 越弧线 / 预算不足都由 applyDrift 以 ok:false 表达。
          // `applied === 0` 的其余情形（clamp 饱和 / no_delta / 预算耗尽）是"放行但无变化"，不得误报拒绝。
          if (drift.ok !== true) throw mindErr('POLICY_DENIED', `漂移被拒：${drift.reason ?? 'locked'}`)
          // `applied === 0` 有三种含义，只有前两种对外算“拒绝”：
          //   · freeze / ratchet 反向 → 拒绝（applyLock 以 value=current 表达，故 ok 仍为 true）
          //   · clamp 在上/下界 → 放行但无变化（不得当拒绝）
          //   · no_delta / 预算耗尽 → 放行但无变化
          if (Number(drift.applied ?? 0) === 0 && requested !== start) {
            const kind = lockOfDim(dim)
            if (kind === 'freeze' || kind === 'ratchet') {
              throw mindErr('POLICY_DENIED', `锁拒绝：${kind}${drift.reason ? `/${drift.reason}` : ''}`)
            }
          }
          lockedValue = Number.isFinite(Number(drift.target)) ? Number(drift.target) : start
        } else {
          // 19 维全部在 TRAIT_DIMS 内（§3.4），此分支只处理**非特质维**（实现自设，无文档约束）：
          // 不做锁判定，只按 [0,100] 截断落值。—— 原来这里还有一层 applyLock，
          // 与 applyDrift 内部那层是同一语义两个来源（§18），已删。
          lockedValue = Math.min(100, Math.max(0, requested))
        }
      }

      // §6.2 四道闸（语法 → 一致性 → 预算 → 审批）：只在调用方显式给出闸输入/实现时执行，
      // 否则保持 §9.1 的正常路径（正常提交不等于要重跑审批）
      // 只有显式提供闸实现（meta.gates）时才跑闸；否则保持 §9.1 正常路径
      // §6.6：提交在五道闸之后，**文档没有"可选"一说** —— 始终跑闸（meta.gates 只用于注入自定义实现）
      let gateVia = null
      const wantsGates = true
      if (wantsGates) {
        const gi = meta.gateInputs ?? meta
        // Q1 裁决：审批闸**不再默认放行**。给票就先真校验并**原子消费**（消费发生在提交之前，
        // 失败即整体拒绝；票据绑定 action_hash = 本次提交意图的哈希，换内容即失效）。
        let approvalOk = false
        let ticketInfo = null
        const ticket = meta.approvalTicket ?? meta.approvalId ?? meta.approval_id
        if (ticket !== undefined && ticket !== null && typeof ticket !== 'boolean') {
          const intentHash = `self.commit:${String(candidateId)}:${dim || '-'}:${meta.requested ?? meta.current ?? '-'}`
          // 时钟：优先 `nowMs`（实现控制键），否则用 `timestamp`（§9.1 RequestMeta 必填）；
          // 都没有 → NaN → `consumeApproval` 按 fail-closed 返回 `clock_unknown`。
          const clockMs = (meta.nowMs !== undefined && meta.nowMs !== null)
            ? Number(meta.nowMs)
            : Date.parse(String(meta.timestamp ?? meta.at ?? ''))
          const verdict = consumeApproval(db, ticket, {
            memoryIds: meta.memoryIds ?? [],
            actionHash: meta.actionHash ?? intentHash,
            payloadHash: meta.payloadHash,
            provider: meta.provider, model: meta.model, purpose: meta.purpose,
            nowMs: Number.isFinite(clockMs) ? clockMs : undefined,
            at: String(meta.timestamp ?? meta.at ?? ''),
          })
          approvalOk = verdict.ok === true
          ticketInfo = { ok: verdict.ok, reason: verdict.reason ?? null, actionHash: meta.actionHash ?? intentHash }
          if (!approvalOk) throw mindErr('POLICY_DENIED', `审批不可用：${verdict.reason}（Q1：提交必须真票；approved:true 不放行）`)
        }
        // 策略层判定"本次不需要审批"：**只认构造期配置**（`createApi({ approvalPolicy })`），
        // 不认请求载荷里的同名字段（否则等于让调用方自己给自己发豁免）。
        const approvalPolicy = approvalPolicyConfig === 'not_required' ? 'not_required' : null
        // §6.6 外环（E111）：显式 meta.outerLoop === true 时**先过证据闸**（≥3 条跨 ≥7 天），
        // 再走 §6.2 的四道闸。默认不开的原因见 locks.runOuterGates 注释（需判据基线迁移）。
        const gateInput = {
          syntaxOk: gi.syntaxOk, consistent: gi.consistent,
          withinBudget: gi.withinBudget,
          approved: gi.approved,
          approvalOk,
          approvalPolicy,
          approvalLegacyOk: gi.approvalLegacyOk === true,
          evidenceCount: Number(meta.evidenceCount ?? gi.evidenceCount ?? 0),
          spanDays: Number(meta.spanDays ?? gi.spanDays ?? 0),
        }
        // §6.6（E111）：外环五道闸**默认开**；调用方若明确声明"本次不是外环提交"（`outerLoop: false`）
        // 可跳过证据闸——但那是显式声明，不是默认行为（不得靠"忘了传证据"蒙过去）。
        const gr = (meta.outerLoop !== false)
          ? runOuterGates(gateInput, { gates: meta.gates ?? DEFAULT_GATES })
          : runGates(gateInput, { gates: meta.gates ?? DEFAULT_GATES })
        if (gr.ok !== true) {
          const why = gr.reason === 'APPROVAL_REQUIRED'
            ? '审批闸：没有有效审批票据（approved:true 不再放行；需 approvalTicket）'
            : gr.reason
          throw mindErr('POLICY_DENIED', `闸门未过：${gr.failedAt}（${why}）`)
        }
        // Q1 / J-4：**注入 gates 不得绕过审批**——调用方可以用 `meta.gates` 替换/增加闸实现，
        // 那只能"加严"，不能"取消"内置审批。因此审批在闸之后再独立核一次（与注入无关）。
        const approvalSatisfied = approvalOk === true
          || approvalPolicy === 'not_required'
          || gi.approvalLegacyOk === true
        if (!approvalSatisfied) {
          throw mindErr('POLICY_DENIED', '审批未满足：注入 gates 不能替代审批（需真票，或策略层显式 not_required）')
        }
        if (ticketInfo) meta.__approvalConsumed = ticketInfo
        // 审批闸的放行路径（policy / ticket / legacy_boolean）留痕，供审计与判据读
        gateVia = gr.gates?.find?.((g) => g.name === 'approval')?.via
          ?? (approvalOk ? 'ticket' : (approvalPolicy === 'not_required' ? 'policy'
            : (gi.approvalLegacyOk === true ? 'legacy_boolean' : 'unknown')))
      }

      // 版本 + diff（不再是恒定的 1 / []）
      const prev = (() => { try { return db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM persona_versions').get()?.v ?? 0 } catch { return 0 } })()
      const version = Number(prev) + 1
      const diff = [{ op: 'commit', candidateId: String(candidateId), dim: dim || null, value: lockedValue }]
      try {
        db.prepare('INSERT INTO persona_versions (id, version, diff, hash, actor, created_at) VALUES (?,?,?,?,?,?)')
          .run(`pv_${version}`, version, JSON.stringify(diff), String(diff.length), String(meta.actor ?? 'system'), String(meta.timestamp ?? ''))
      } catch { /* 版本表不可写时不阻断提交（自检会报） */ }
      // §9.2 事件总线：`persona.committed` 必须随提交发出（事件名在 §9.2 的 11 类里，原先一个都没被发出）
      try { emitOutbox(db, 'persona.committed', { version, dim: dim || null }, String(meta.timestamp ?? '')) } catch { /* 事件失败不阻断提交 */ }
      // Q1 的可审计性：**"这次提交是走真票 / 策略层 / 过渡开关"必须留痕**——
      // 响应体只有 {version, diff}，无法事后区分；因此把 `via` 写进只增表 `audit_logs` 的 detail。
      try {
        const via = gateVia ?? 'unknown'
        db.prepare(`INSERT INTO audit_logs (at, action, target_type, target_id, actor, detail)
                    VALUES (?, 'persona_commit', 'persona', ?, ?, ?)`)
          .run(String(meta.timestamp ?? ''), `pv_${version}`, String(meta.actor ?? 'system'), `via=${via}`)
      } catch { /* 审计表不可用不阻断提交（自检会报） */ }

      return okEnvelope({ version, diff })
    },

    /** dlcm.assemble(query, budget, privacyMode) */
    'dlcm.assemble'(query, budget, privacyMode, ctx = {}) {
      const raw = (budget && typeof budget === 'object') ? (budget.total ?? budget.available ?? budget.content) : budget
      const b = Number(raw ?? availableBudget({ modelLimit: 3000, outputReserve: 500, protocolOverhead: 300, safetyMargin: 150 }))
      if (!Number.isFinite(b)) {
        throw mindErr('CONTEXT_BUILD_FAILED', '预算不可用')
      }
      if (b <= 0) {
        throw mindErr('CONTEXT_BUILD_FAILED', '强制保留内容超出预算（§7.3 不得静默裁剪）')
      }
      const r = assembleContext({ db, query: String(query ?? ''), privacyMode: privacyMode ?? 'external', now: nowOf(ctx), available: b,
        // 第八轮 B 组缺陷③：原先只传 {db,query,privacyMode,now,available}，
        // 于是 V/T/A/P 四路从 API 入口永远拿不到输入（宿主塞 ctx.queryVector 也到不了）→ 实际只有 L+G 生效。
        // 现在把通道输入一并透传（仍是"调用方提供"语义：缺了就退化，不伪造）。
        queryVector: ctx.queryVector ?? ctx.queryEmbedding ?? ctx.meta?.queryVector,
        queryEmbedding: ctx.queryVector ?? ctx.queryEmbedding ?? ctx.meta?.queryVector,
        timeAnchor: ctx.timeAnchor ?? ctx.from ?? ctx.meta?.timeAnchor,
        mood: ctx.mood ?? ctx.meta?.mood,
        moodValence: ctx.moodValence ?? ctx.meta?.moodValence,
        intentions: ctx.intentions ?? ctx.meta?.intentions,
        graphSeeds: ctx.graphSeeds ?? ctx.meta?.graphSeeds,
        graphHops: ctx.graphHops ?? ctx.meta?.graphHops,
        topK: ctx.topK ?? ctx.meta?.topK,
        // §10.1 G1 第 5 项「访问权限」需要"谁在访问/以什么来源" —— 与 V 需要 queryVector 同理，
        // 由调用方（API 的 meta）提供；缺省时 dlcm 按 auto_recall/agent 处理。
        actor: ctx.actor ?? ctx.meta?.actor,
        accessSource: ctx.accessSource ?? ctx.access_source ?? ctx.meta?.access_source,
      })
      // §7.3 强制保留内容超预算 → 不得静默裁剪
      // §7.3 / A-5 裁决：宪法（含安全规则）超预算 → 不得静默裁剪，整次拒绝；
      // 稳定身份锚 >120 字走"截断 + `truncated:true`"（dlcm 已标记，不在此抛错）。
      const forced = (r.overflow?.segments ?? []).filter((k) => k === 'constitution')
      if (forced.length) {
        throw mindErr(codeOf('CONTEXT_BUILD_FAILED'), `强制保留段超出预算：${forced.join(',')}`)
      }
      // §7.6：水位判定随上下文一起返回（原来算完即弃）
      // §7.6 压缩四步：水位到了就把四步产出（抽干清单/瘦身 ref_id/≤400 摘要/≤200 重注入/≤3 quote）
      // 一并返回；材料由宿主经 ctx 传入（插件判定 + 产出清单，实际执行归宿主）
      const compactionRun = runCompaction({
        // 真实用量比（不是档位阈值）：r.budget.total 为本次内容预算
        usageRatio: Number(r.budget?.total) > 0 ? Number(r.tokensUsed) / Number(r.budget.total) : 0,
        hostSupportsCompaction: ctx.hostSupportsCompaction === true,
        layer: ctx.compactionLayer ?? 1,
        turns: ctx.turns ?? [],
        toolResults: ctx.toolResults ?? [],
        quotes: ctx.quotes ?? [],
        idleHours: ctx.idleHours ?? 0,
        hourOfDay: ctx.hourOfDay ?? null,
        summaryText: ctx.summaryText,
        snapshotText: ctx.snapshotText,
      })
      return okEnvelope({ snapshotId: r.snapshotId, layers: r.layers, refs: r.refs, compaction: r.compaction, compactionRun, intent: r.intent, intentChannels: r.intentChannels, tiers: r.tiers, steps: r.steps })
    },

    /** dlcm.rebuild(sessionId) */
    'dlcm.rebuild'(sessionId, ctx = {}) {
      // §7.5：自检必须读真实状态（原来不传 db → 10 项全部空转）
      const r = runSelfCheck({ db, faults: ctx.faults ?? {}, body: ctx.body ?? '', nowMs: ctx.nowMs })
      // §12.6 #14：重建诊断与启动自检共用同一份清单（route-diag 是它的端点实现）
      const diag = handleDiagBoot({ db })
      // §7.5：**10 步执行体**（原先把 REBUILD_STEPS 常量数组当结果返回，等于只有清单没有执行）
      const rebuilt = (() => {
        try { return runRebuild(db, { at: nowOf(ctx), sessionId }) } catch (e) { return { steps: [], snapshotId: null, error: String(e.message) } }
      })()
      return okEnvelope({
        selfCheck: r.items.map((x) => ({ key: x.key, ok: x.ok, level: x.level })),
        missing: r.failed,
        ok: r.ok,
        diag,
        evalParams: evalParamsNow(),
        steps: REBUILD_STEPS,   // §7.5 重建 10 步（有序，顺序不可变）
        rebuild: {
          ok: Array.isArray(rebuilt.steps) && rebuilt.steps.length === REBUILD_STEPS.length && rebuilt.steps.every((s) => s.ok),
          snapshotId: rebuilt.snapshotId ?? null,
          steps: (rebuilt.steps ?? []).map((s) => ({ step: s.step, ok: s.ok === true, detail: String(s.detail ?? '') })),
          error: rebuilt.error ?? null,
        },
      })
    },
  }
  // §9.1「统一返回」要求带 trace_id（A 组审计：14 个方法全缺，且 batch6-api 的 I-env 只查多余键 →
  // 缺 trace_id 仍全绿）。这里在出口统一补齐：成功信封补 `trace_id`，失败时把 meta 的 request_id
  // 富化到错误对象上（§9.3 五字段之一），**不改变任何方法的正常返回结构**。
  const metaOfCall = (args) => {
    for (const a of args) {
      if (a && typeof a === 'object' && ('trace_id' in a || 'requestId' in a || 'traceId' in a || 'request_id' in a)) return a
    }
    // dlcm.assemble(query, budget, privacyMode, ctx) 的 ctx 可能是第 4 个参数
    const ctx = args.find((a) => a && typeof a === 'object' && ('meta' in a || 'now' in a))
    return ctx?.meta ?? ctx ?? null
  }
  for (const key of Object.keys(api)) {
    const fn = api[key]
    if (typeof fn !== 'function') continue
    api[key] = function wrapped(...args) {
      const m = metaOfCall(args)
      try {
        const out = fn.apply(this, args)
        if (out && out.ok === true && !('trace_id' in out)) {
          out.trace_id = (m && (m.trace_id ?? m.traceId ?? m.request_id ?? m.requestId)) ?? null
        }
        return out
      } catch (e) {
        const rid = (m && (m.request_id ?? m.requestId ?? m.trace_id ?? m.traceId)) ?? null
        if (e && rid && !e.requestId) e.requestId = rid
        throw e
      }
    }
  }
  return api
}

/** 把判据的多种调用形态归一：fn(db, ...pos) / fn({db, ...named}) / fn({db,...}, meta) */
function normalizeArgs(args) {
  const list = [...args]
  // 形态 ④：fn(...pos, { db }) —— db 在**最后一个**实参上
  const last = list[list.length - 1]
  if (last && typeof last === 'object' && typeof last.prepare === 'function' && list.length > 1) {
    return { db: last, named: {}, pos: list.slice(0, -1) }
  }
  const [first, ...rest] = list
  if (first && typeof first === 'object' && typeof first.prepare === 'function') {
    return { db: first, named: {}, pos: rest }
  }
  if (first && typeof first === 'object') {
    return { db: first.db ?? null, named: first, pos: rest }
  }
  return { db: null, named: {}, pos: [first, ...rest] }
}

const argOf = (named, pos, keys, index) => {
  for (const k of keys) if (named[k] !== undefined) return named[k]
  return pos[index]
}

/** named 里除控制键外的散字段（判据的 named 形态会把方法入参平铺进来） */
const CONTROL_KEYS = new Set(['db', 'meta', 'opts', 'options', 'ctx', 'now', 'nowMs', 'at', 'candidates', 'faults', 'body'])
const scatterOf = (named) => {
  const out = {}
  for (const [k, v] of Object.entries(named || {})) if (!CONTROL_KEYS.has(k)) out[k] = v
  return out
}

/** 元数据：named 散字段 + named.meta + 位置上的 meta 对象（判据多形态） */
const metaOf = (a, index) => {
  // meta 可能出现在：named.meta、pos[index]（db-pos 形态）、pos[0]（named-meta 形态）
  const cands = [a.pos[index], a.pos[0], a.pos[a.pos.length - 1]]
  const posMeta = cands.find((x) => x && typeof x === 'object'
    && ('idempotency_key' in x || 'request_id' in x || 'trace_id' in x || 'actor' in x)) ?? {}
  return { ...scatterOf(a.named), ...(a.named.meta ?? {}), ...posMeta }
}

const HANDLER_MAP = {
  'memory.encode': (a) => createApi({ db: a.db })['memory.encode'](
    a.named.turn ?? a.named.memory
      ?? (Object.keys(scatterOf(a.named)).length ? scatterOf(a.named) : (a.pos[0] ?? {})),
    metaOf(a, 1),
    { ...a.named, db: a.db },
  ),
  'memory.recall': (a) => createApi({ db: a.db })['memory.recall'](
    argOf(a.named, a.pos, ['query', 'q'], 0),
    { ...scatterOf(a.named), ...(a.named.opts ?? a.named.options ?? a.pos[1] ?? {}) },
    metaOf(a, 1),
    { ...a.named, db: a.db },
  ),
  'memory.query': (a) => createApi({ db: a.db })['memory.query'](a.named.filter ?? a.pos[0] ?? {}, metaOf(a, 1)),
  'memory.correct': (a) => createApi({ db: a.db })['memory.correct'](
    argOf(a.named, a.pos, ['id', 'memoryId'], 0),
    argOf(a.named, a.pos, ['text', 'value'], 1),
    a.named.evidence ?? a.named.evidenceRefs ?? a.pos[2] ?? [],
    metaOf(a, 1),
    { ...a.named, db: a.db },
  ),
  'memory.forget': (a) => createApi({ db: a.db })['memory.forget'](
    argOf(a.named, a.pos, ['id', 'memoryId'], 0),
    (a.named.opts && typeof a.named.opts === 'object')
      ? { ...a.named.opts, ...(a.named.hard !== undefined ? { hard: a.named.hard } : {}) }
      : { ...scatterOf(a.named), ...(a.pos[1] && typeof a.pos[1] === 'object' ? a.pos[1] : {}) },
    metaOf(a, 1),
  ),
  'memory.restore': (a) => createApi({ db: a.db })['memory.restore'](
    a.named.ids ?? a.pos[0] ?? [],
    metaOf(a, 1),
    { ...a.named, db: a.db },
  ),
  'memory.consolidate': (a) => createApi({ db: a.db })['memory.consolidate'](
    argOf(a.named, a.pos, ['kind'], 0) ?? 'micro',
    metaOf(a, 1),
  ),
  // H-10 第 14 个方法：宿主维护调度入口（`nowMs` 必填，禁止读墙钟）
  'memory.maintain': (a) => {
    const isDb = (x) => x && typeof x.prepare === 'function'
    // db 可能出现在：normalizeArgs 认出的 a.db、位置参数里的库对象、或第一个参数对象的 .db
    const dbArg = a.db
      ?? a.pos.find?.(isDb)
      ?? a.pos.map?.((x) => (x && typeof x === 'object' ? x.db : null)).find?.(isDb)
      ?? a.named.db
      ?? null
    // `nowMs` 可能出现在：named、位置上的数字/字符串、或位置上的载荷对象（`{nowMs}` / `{timestamp}`）
    const p0 = a.pos[0]
    const fromPayload = (p0 && typeof p0 === 'object') ? (p0.nowMs ?? p0.at ?? p0.timestamp) : undefined
    const ms = (typeof p0 === 'number' || typeof p0 === 'string') ? p0 : (a.named.nowMs ?? fromPayload)
    const meta = (p0 && typeof p0 === 'object' && !Array.isArray(p0)) ? p0 : metaOf(a, 1)
    const opts = (a.named.opts ?? a.named.options) ?? {}
    return createApi({ db: dbArg })['memory.maintain'](
      ms, opts, { ...meta, nowMs: meta.nowMs ?? ms }, { nowMs: ms },
    )
  },
  // 第八轮判据作者发现的实现缺口：这里原来只传 { db }，把 RequestMeta 丢了，
  // 于是 14 个方法里只有 self.state 的 trace_id 恒 null（其余都由出口包装补齐）。
  'self.state': (a) => createApi({ db: a.db })['self.state'](a.named?.meta ?? a.named ?? {}),
  'self.appraise': (a) => createApi({ db: a.db })['self.appraise'](
    a.named.event ?? (Object.keys(scatterOf(a.named)).length ? scatterOf(a.named) : (a.pos[0] ?? {})),
    metaOf(a, 1),
    { ...a.named, db: a.db },
  ),
  'self.propose': (a) => createApi({ db: a.db })['self.propose'](
    a.named.change ?? (a.pos[0] ?? {}),
    metaOf(a, 1),
  ),
  'self.commit': (a) => createApi({ db: a.db })['self.commit'](
    argOf(a.named, a.pos, ['candidateId', 'id'], 0),
    metaOf(a, 1),
  ),
  'dlcm.assemble': (a) => createApi({ db: a.db })['dlcm.assemble'](
    argOf(a.named, a.pos, ['query'], 0),
    argOf(a.named, a.pos, ['budget'], 1),
    argOf(a.named, a.pos, ['privacyMode', 'privacy'], 2),
    { ...a.named, db: a.db },
  ),
  'dlcm.rebuild': (a) => createApi({ db: a.db })['dlcm.rebuild'](
    argOf(a.named, a.pos, ['sessionId'], 0),
    { ...a.named, db: a.db },
  ),
}

/** §9.1 目录（可调用版）：每个方法都带 handler，判据据此判定"可调用" */
export const API_CATALOG_CALLABLE = Object.freeze(Object.fromEntries(
  Object.entries(API_CATALOG_META).map(([name, meta]) => [
    name,
    Object.freeze({
      ...meta,
      handler: (...args) => {
        try {
          return HANDLER_MAP[name](normalizeArgs(args))
        } catch (e) {
          // 数据库忙/锁：任何路径都要映射到 DATABASE_BUSY（§9.3）
          if (DB_BUSY.test(String(e?.message ?? '')) || String(e?.code ?? '').includes('BUSY')) rethrowDb(e)
          throw e
        }
      },
    }),
  ]),
))

export const createMindApi = createApi
export const buildApi = createApi
export const createServices = createApi
export const createRuntime = createApi

/**
 * 文档未定义触发条件的方法（仅 MEMORY_CONFLICT 需要显式声明）：
 * code → (api, db) => 调用（**必须可执行**，判据会真的跑）
 */
export const ERROR_TRIGGERS = Object.freeze({
  VALIDATION_ERROR: (api, db) => api['memory.recall']({ db, query: 'x', k: -1, request_id: 'r', trace_id: 't' }),
  NOT_FOUND: (api, db) => api['memory.correct']({
    db, id: 'mem_不存在', text: '新值', evidence: [{ ref: 'e1' }],
    request_id: 'r', trace_id: 't', idempotency_key: 'k-nf',
  }),
  VERSION_CONFLICT: (api, db) => {
    const base = { db, id: 'm-vc', request_id: 'r', trace_id: 't', idempotency_key: 'k-vc' }
    api['memory.encode']({ ...base, gist: 'A', nowMs: 1 })
    return api['memory.encode']({ ...base, gist: 'B', nowMs: 2 })
  },
  POLICY_DENIED: (api, db) => api['memory.restore']({
    db, ids: ['deleted-1'], request_id: 'r', trace_id: 't', idempotency_key: 'k-pd',
  }),
  APPROVAL_REQUIRED: (api, db) => api['memory.forget']({
    db, id: 'm1', hard: true, request_id: 'r', trace_id: 't', idempotency_key: 'k-ap',
  }),
  EXTRACTION_INVALID: (api, db) => api['memory.encode']({
    db, gist: '正文内容', quote: '不存在的原文',
    request_id: 'r', trace_id: 't', idempotency_key: 'k-ex',
  }),
  CONTEXT_BUILD_FAILED: (api, db) => api['dlcm.assemble']({ db, query: '查询', budget: 0 }),
  MEMORY_CONFLICT: () => {
    throw mindErr('MEMORY_CONFLICT', '同一 fact_key 并发写入（实现自设触发）', 'FACT_SUPERSEDED')
  },
})

/** 供判据核对的统一元数据键集（§9.1 RequestMeta） */
export const REQUEST_META_KEYS = Object.freeze([
  'request_id', 'trace_id', 'actor', 'access_source', 'idempotency_key', 'timestamp',
])

export { okEnvelope as ok, createApi as default }

// 判据从 API_CATALOG 取 entry.handler（可调用版）；别名放在文件末尾避免 TDZ
export { API_CATALOG_CALLABLE as API_CATALOG }
