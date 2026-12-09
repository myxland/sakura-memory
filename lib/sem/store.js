/**
 * L-Sem 实现：4 方法契约（recall / encode / redact / health）。
 *
 * 设计依据：v4.0 §4.1（契约 4 方法；第一版只有 SQLite 实现）、§4.8（redact 必须执行完整语义，
 * 五态返回，不得裸布尔）、§5.1（quote 必须是原文子串；显著性门 0.45 → quarantine）、
 * §12.6（敏感字段级加密；title/事实键只放脱敏短标签；索引只含脱敏文本）。
 *
 * 约束：
 * - 本模块是 L-Sem 主库的**唯一写入口**。
 * - 敏感正文加密存储（AES-256-GCM，KEK 在数据目录之外）。
 * - 删除 = 清正文/索引/向量 + 账本墓碑；**不轮换 KEK**。
 * - 检索走两段：FTS 先出候选 → 纯函数评分（sem/scoring + sem/recall）。
 *
 * 偏离（DEVIATIONS D-008）：无 NER，索引前脱敏为**规则级**（手机/邮箱/证件号打码），
 * 不是通用实体识别。
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { canonicalHash } from '../util/hash.js'
import { clipText, matchExpression, tokenize, looksSensitive } from '../util/text.js'
import { cosine, fromStored, toBlob } from './embedding.js'
import { localDate, tzOffsetText, nowMs } from '../util/time.js'
import { halfLifeOf } from './half-life.js'
import { buildNormalizer, freshness, importance, rank, relevance, clamp01 } from './scoring.js'
import { buildTrace, planRecall, selectHits, renderMemorySection, isChitchat } from './recall.js'
import { listMuted } from './mute.js'
import { getParams } from '../params.js'
import { withTx, getMeta, setMeta, health as dbHealth, nextSemCommitSeq } from '../db/db.js'
import { appendLedgerEntry, readLedger, reduceLedger, isUsageRevoked, verifyLedger } from '../self/ledger.js'
import { g1 } from '../safety/privacy.js'
import { statSafe } from '../util/atomic.js'
import { layout } from '../sys/paths.js'
import { MindError } from '../errors.js'
import { checkWrite, auditRejection, requestFingerprint } from '../safety/write-gate.js'
import { resolvePerson, linkMemory } from '../self/persons.js'
import { parseSixElements, buildSixElementQuery, normalizeChapter } from './elements.js'
import { entityMemoryRows } from './entity.js'
import { fuseHits } from './hybrid.js'
import { sentenceScore } from './rerank.js'
import { indexKeySentences, keySentences } from './key-sentences.js'
import { listPersons } from '../self/persons.js'
import { canAccess } from '../self/person-access.js'
import { ulid } from '../util/ids.js'
import { humanAge } from '../util/time.js'
import { BUDGET, SCORING, HALF_LIFE_DAYS, FADE } from '../constants.js'

const ENC_PREFIX = 'enc:v1:'

/** 规则级脱敏（进索引前） */
export function scrubForIndex(text) {
  return String(text || '')
    .replace(/\b1[3-9]\d{9}\b/g, '[电话]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[邮箱]')
    .replace(/\b\d{17}[\dxX]\b/g, '[证件]')
    .replace(/\b\d{3,4}[- ]?\d{7,8}\b/g, '[号码]')
}

function encField(text, kek) {
  const key = Buffer.from(kek.keyHex, 'hex')
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()])
  const tag = c.getAuthTag()
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`
}

function decField(value, kek) {
  if (typeof value !== 'string' || !value.startsWith(ENC_PREFIX)) return value
  if (!kek) return null
  const [, , ivB64, tagB64, ctB64] = value.split(':')
  const key = Buffer.from(kek.keyHex, 'hex')
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'))
    d.setAuthTag(Buffer.from(tagB64, 'base64'))
    return Buffer.concat([d.update(Buffer.from(ctB64, 'base64')), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

export function decryptField(value, kek) { return decField(value, kek) }

const SENSITIVE = new Set(['personal', 'sensitive', 'restricted'])

function originToImportanceKey(origin, epistemic) {
  if (epistemic === 'confirmed') return 'userConfirmed'
  switch (origin) {
    case 'heard':
    case 'said':
      return 'originalEvent'
    case 'inferred':
      return 'inferred'
    case 'imported':
      return 'aggregated'
    case 'dreamed':
      return 'hypothesis'
    default:
      return 'none'
  }
}

/** 显著性（§5.1）：sal = .30·novelty + .25·affect + .20·goal + .15·self + .10·social */
export function computeSalience(parts = {}) {
  const n = clamp01(parts.novelty ?? 0)
  const a = clamp01(parts.affect ?? 0)
  const g = clamp01(parts.goal ?? 0)
  const s = clamp01(parts.self ?? 0)
  const so = clamp01(parts.social ?? 0)
  return clamp01(0.3 * n + 0.25 * a + 0.2 * g + 0.15 * s + 0.1 * so)
}

/**
 * 建立 L-Sem 访问器。
 * @param {{dataDir:string, db:import('node:sqlite').DatabaseSync, kek:object, digestKey?:object, tz?:string}} args
 */
export function createSemanticStore(args) {
  const { dataDir, db, kek } = args
  const tz = args.tz ?? process.env.DSH_MIND_TZ ?? 'Asia/Hong_Kong'
  const L = layout(dataDir)
  const ledgerPath = L.ledger
  /** 向量提供者：用 getter 取（createMind 同步、ONNX 加载异步）；没装 onnxruntime 时为 null → β=0 */
  const getEmbedder = args.getEmbedder ?? (() => args.embedder ?? null)

  function counts() {
    const row = db.prepare('SELECT lifecycle, COUNT(*) AS c FROM memories GROUP BY lifecycle').all()
    const total = db.prepare('SELECT COUNT(*) AS c FROM memories').get()
    return { total: Number(total?.c ?? 0), byLifecycle: Object.fromEntries(row.map((r) => [r.lifecycle, Number(r.c)])) }
  }

  /**
   * 写入一条语义记忆。
   * @param {{
   *   text:string, quote?:string, gist?:string, title?:string, type?:string, origin?:string,
   *   sensitivity?:string, importance?:number, factKey?:string, value?:string,
   *   salience?:number|{novelty:number,affect:number,goal:number,self:number,social:number},
   *   epistemic?:string, owner?:string, scopeType?:string, scopeId?:string,
   *   occurredAt?:string, validUntil?:string, pinned?:boolean, opId?:string, nowMs?:number
   * }} input
   * @returns {{ok:true, accepted:true, id:string, merged?:boolean, superseded?:string}
   *          | {ok:true, accepted:false, quarantined:true, id:string, reason:string}
   *          | {ok:false, reason:string, error:string}}
   */
  function encode(input = {}) {
    const text = input.text
    // P0-5：可选把这条记忆挂到某个人身上（按 id / 名字 / 别名解析）
    let personId = null
    if (input.person) {
      const pr = resolvePerson(db, input.person, { create: true, nowMs: input.nowMs })
      if (pr.ok) personId = pr.id
    } else if (input.personId) {
      personId = String(input.personId)
    }
    if (typeof text !== 'string' || !text.trim()) {
      return { ok: false, reason: 'EXTRACTION_INVALID', error: '缺少正文' }
    }
    const now = input.nowMs ?? nowMs()
    const sensitivity = input.sensitivity ?? 'personal'
    const epistemic = input.epistemic ?? 'observed'

    // quote 必须是原文子串（§5.1）
    if (input.quote !== undefined) {
      if (typeof input.quote !== 'string' || !text.includes(input.quote)) {
        return { ok: false, reason: 'QUOTE_NOT_SUBSTRING', error: 'quote 必须是原文子串' }
      }
    }
    // title / factKey 只允许脱敏短标签（§12.6）
    if (input.title && (looksSensitive(input.title) || input.title.length > 40)) {
      return { ok: false, reason: 'VALIDATION_ERROR', error: 'title 只能是脱敏短标签（≤40 字，不得含电话/邮箱/证件/地址）' }
    }
    if (input.factKey && (looksSensitive(input.factKey) || input.factKey.length > 24)) {
      return { ok: false, reason: 'VALIDATION_ERROR', error: 'fact_key 形如「对象.方面」且 ≤24 字，不得含敏感信息' }
    }

    const contentHash = canonicalHash({ text: text.trim() })
    const existing = db.prepare('SELECT id, memory_strength FROM memories WHERE content_hash = ?').get(contentHash)

    // G-Write（§12.1）：来源 / 授权 / 敏感 / 冲突 / 幂等；拒绝时写审计并返回结构化错误
    const idemKey = input.idempotencyKey ?? `mem:${contentHash}`
    const fp = requestFingerprint({ type: 'memory', text: text.trim(), factKey: input.factKey, value: input.value })
    const idem = db.prepare('SELECT request_hash, result_id FROM write_idempotency WHERE key = ?').get(idemKey)
    if (idem) {
      if (idem.request_hash !== fp) return { ok: false, reason: 'VERSION_CONFLICT', error: '同一幂等键对应不同内容' }
      if (idem.result_id) return { ok: true, accepted: true, id: idem.result_id, idempotent: true }
    }
    const rememberIdem = (resultId) => {
      try {
        db.prepare('INSERT INTO write_idempotency(key, request_hash, result_id, at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET request_hash=excluded.request_hash, result_id=excluded.result_id, at=excluded.at').run(
          idemKey, fp, resultId, new Date(now).toISOString(),
        )
      } catch {
        /* 幂等表写失败不影响主写 */
      }
    }
    let existingFactValue = null
    if (input.factKey) {
      const cur = db.prepare("SELECT value FROM memories WHERE fact_key = ? AND epistemic_axis = 'current' AND lifecycle != 'deleted'").get(input.factKey)
      existingFactValue = cur?.value ?? null
    }
    const gateSource = input.origin === 'imported' ? 'import' : input.origin === 'derived' ? 'system' : input.origin === 'dream' ? 'dream' : 'user'
    const gate = checkWrite({
      source: gateSource,
      type: input.correct ? 'memory_correct' : 'memory',
      sensitivity,
      hasApproval: input.approved === true || !['sensitive', 'restricted'].includes(sensitivity),
      refs: [],
      factKey: input.factKey,
      value: input.value,
      existingFactValue,
      idempotencyKey: idemKey,
      requestHash: fp,
      seenIdempotency: null,
      quotaLeft: input.quotaLeft,
      gateAvailable: true,
    })
    if (!gate.ok) {
      try {
        auditRejection(db, { actor: input.actor ?? 'system', action: 'memory.write', target: input.factKey ?? null, code: gate.code, reason: gate.reason })
      } catch {
        /* 审计失败不改变拒绝 */
      }
      return { ok: false, reason: gate.code, error: gate.reason }
    }

    // 显著性门（§5.1）：< 0.45 → quarantine，不直接入库也不丢弃
    // 例外：用户显式要求记住（explicit）时，显著性取 max(计算值, 0.6)
    //       —— 显式指令本身就是最强的显著性信号；自动抽取路径不得设此标记。
    const computed = typeof input.salience === 'number'
      ? clamp01(input.salience)
      : computeSalience({ novelty: existing ? 0.2 : 0.8, affect: input.affect ?? 0, goal: input.goal ?? 0, self: input.self ?? 0, social: input.social ?? 0 })
    const sal = input.explicit ? Math.max(computed, 0.6) : computed
    if (sal < 0.45) {
      const qid = ulid(now)
      withTx(db, () => {
        db.prepare('INSERT INTO quarantine(id, at, reason, payload, status) VALUES(?,?,?,?,?)').run(
          qid,
          new Date(now).toISOString(),
          `salience_below_gate(${sal.toFixed(3)})`,
          JSON.stringify({ title: input.title ?? null, sensitivity, ...(SENSITIVE.has(sensitivity) ? {} : { text: text.trim().slice(0, 500), gist: input.gist ?? text.trim().slice(0, 60), type: input.type ?? 'semantic', origin: input.origin ?? 'inferred' }) }),
          'pending',
        )
      })
      rememberIdem(qid)
      return { ok: true, accepted: false, quarantined: true, id: qid, reason: `salience=${sal.toFixed(3)}` }
    }

    // 同内容 → 合并（取更强证据，access_count 相加的语义用 s_strength 表达）
    if (existing) {
      withTx(db, () => {
        db.prepare('UPDATE memories SET s_strength = MIN(10, s_strength + 0.5), importance = MAX(importance, ?) WHERE id = ?').run(
          clamp01(input.importance ?? 0.5),
          existing.id,
        )
      })
      if (personId) linkMemory(db, personId, existing.id)
      rememberIdem(existing.id)
      return { ok: true, accepted: true, id: existing.id, merged: true }
    }

    const id = ulid(now)
    const encrypted = SENSITIVE.has(sensitivity)
    const field = (v) => (v == null ? null : encrypted ? encField(v, kek) : String(v))
    const halfLife = halfLifeOf(input.type ?? 'semantic')
    const importanceValue = clamp01(input.importance ?? 0.5)
    const local = localDate(now, tz)

    let supersededId = null
    let commitSeq = null
    try {
      withTx(db, () => {
        // 每次写事务分配一个单调提交号（§5.2 / §10.1 切点判据）
        commitSeq = nextSemCommitSeq(db)
        // fact_key 冲突：旧条 superseded（不删），新条 active（§5.2）
        if (input.factKey) {
          const old = db.prepare(
            "SELECT id, value FROM memories WHERE fact_key = ? AND epistemic_axis = 'current' AND lifecycle != 'deleted'",
          ).get(input.factKey)
          if (old && old.value !== (input.value ?? null)) {
            db.prepare("UPDATE memories SET epistemic_axis = 'superseded' WHERE id = ?").run(old.id)
            db.prepare('INSERT INTO memory_events(id, memory_id, at, kind, from_state, to_state, actor, note) VALUES(?,?,?,?,?,?,?,?)').run(
              ulid(now), old.id, new Date(now).toISOString(), 'supersede', 'current', 'superseded', 'system', input.factKey,
            )
            supersededId = old.id
          }
        }
        db.prepare(
          `INSERT INTO memories(
             id, owner_id, scope_type, scope_id, memory_type, title, gist, detail, quote,
             origin, epistemic_status, confidence, importance, s_strength, memory_strength, half_life_days,
             fact_key, value, sensitivity, cloud_policy, lifecycle, review, epistemic_axis,
             created_at, occurred_at, last_reinforced_at, valid_until, local_date, tz_offset, content_hash, commit_seq, chapter, section, source_ref, chunk_index, pinned
           ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          id,
          input.owner ?? 'owner',
          input.scopeType ?? 'user',
          input.scopeId ?? null,
          input.type ?? 'semantic',
          field(input.title ?? null),
          field(input.gist ?? clipText(text, 200)),
          field(clipText(text, 2000)),
          field(input.quote ?? null),
          input.origin ?? 'heard',
          epistemic,
          clamp01(input.confidence ?? 0.5),
          importanceValue,
          1,
          1,
          Number.isFinite(halfLife) ? halfLife : null,
          input.factKey ?? null,
          input.value ?? null,
          sensitivity,
          SENSITIVE.has(sensitivity) ? 'redact' : 'allow',
          'active',
          input.review ?? 'none', // 导入的待审候选传 'quarantined'（§8.3：审批前不得召回）
          'current',
          new Date(now).toISOString(),
          input.occurredAt ?? null,
          new Date(now).toISOString(),
          input.validUntil ?? null,
          local,
          tzOffsetText(now, tz),
          contentHash,
          commitSeq,
          input.chapter ? normalizeChapter(input.chapter) : null,
          input.section ?? null,
          input.sourceRef ?? null,
          Number.isFinite(Number(input.chunkIndex)) ? Number(input.chunkIndex) : null,
          input.pinned ? 1 : 0,
        )
        // 索引只放脱敏文本（§12.6）
        const idxTokens = tokenize(scrubForIndex(`${input.title ?? ''} ${input.gist ?? ''} ${clipText(text, 2000)}`))
        if (idxTokens) {
          db.prepare('INSERT INTO memory_fts(memory_id, tokens) VALUES(?,?)').run(id, idxTokens)
        }
        try { indexKeySentences(db, { memoryId: id, text, topic: input.chapter ?? input.section ?? '', nowMs: now }) } catch { /* 关键句索引不是写入必需 */ }
      })
    } catch (error) {
      return { ok: false, reason: 'DATABASE_BUSY', error: `写入失败：${error.message}` }
    }
    if (personId) linkMemory(db, personId, id)
    rememberIdem(id)
    return { ok: true, accepted: true, id, superseded: supersededId, commitSeq }
  }

  /**
   * 召回。
   * @param {{query:string, k?:number, includeArchived?:boolean, weakEnabled?:boolean,
   *          owner?:string, scope?:{type:string,id:string}, nowMs?:number, contextCue?:number,
   *          recordAccess?:boolean, actor?:string, accessSource?:string}} input
   */
  function inferChapter(text = '') {
  const m = String(text).match(/第\s*[0-9一二三四五六七八九十百]+\s*章[^\n·]{0,30}/u)
  return m ? normalizeChapter(m[0]) : null
}

function recall(input = {}) {
  if (input.sixElements) {
    const stmt = typeof input.sixElements === 'string' ? input.sixElements : input.sixElements.stmt
    const e = parseSixElements(stmt)
    input = { ...input, query: buildSixElementQuery(stmt) }
  }
    const now = input.nowMs ?? nowMs()
    const plan = planRecall(input)
    if (plan.gated) {
      return { hits: [], injected: '', trace: buildTrace({ plan, stats: { candidates: 0, eligible: 0 }, rejects: [], hits: [] }), gated: true }
    }
    const expr = matchExpression(input.query)
    if (!expr) {
      return { hits: [], injected: '', trace: buildTrace({ plan, stats: { candidates: 0, eligible: 0 }, rejects: [], hits: [] }), gated: false }
    }
    const owner = input.owner ?? 'owner'
    const nowIso = new Date(now).toISOString()
    const params = [expr, owner, nowIso, nowIso]
    let sql = `
      SELECT m.*, f.raw FROM (
        SELECT memory_id, bm25(memory_fts) AS raw FROM memory_fts WHERE memory_fts MATCH ?
      ) f JOIN memories m ON m.id = f.memory_id
      WHERE m.owner_id = ?
        AND m.review NOT IN ('quarantined','rejected')
        AND m.epistemic_axis != 'retracted'
        AND (m.valid_until IS NULL OR m.valid_until > ?)
        AND (m.valid_from IS NULL OR m.valid_from <= ?)
    `
    if (!plan.includeArchived) {
      sql += " AND m.lifecycle IN ('active','dormant')"
    } else {
      sql += " AND m.lifecycle IN ('active','dormant','archived')"
    }
    let personFilter = input.personId ? String(input.personId) : null
    if (!personFilter && input.person) {
      const pr = resolvePerson(db, input.person, { create: false })
      if (pr.ok) personFilter = pr.id
    }
    if (personFilter) {
      sql += ' AND EXISTS (SELECT 1 FROM person_memories pm WHERE pm.person_id = ? AND pm.memory_id = m.id)'
    }
    if (input.sessionId) {
      sql += " AND (m.scope_type != 'session' OR m.scope_id = ?)"
      params.push(String(input.sessionId))
    }
    const chapter = normalizeChapter(input.chapter ?? inferChapter(input.query))
    if (chapter) {
      sql += ' AND (m.chapter IS NULL OR m.chapter = ?)'
      params.push(String(chapter))
    }
    sql += ' ORDER BY f.raw ASC LIMIT ?'
    if (personFilter) params.push(personFilter)
    const mutedIds = listMuted(db)
    if (mutedIds.length) {
      sql = sql.replace(' ORDER BY f.raw ASC', ' AND m.id NOT IN (' + mutedIds.map(() => '?').join(',') + ') ORDER BY f.raw ASC')
      for (const id of mutedIds) params.push(id)
    }
    params.push(plan.poolSize)
    let pool
    try {
      pool = db.prepare(sql).all(...params)
    } catch (error) {
      throw new MindError('DATABASE_BUSY', 'DB_LOCKED', { message: `召回失败：${error.message}` })
    }

    // 账本与 G1 前置（§5.10 表格 / §16.5-11）：账本损坏 → 整体阻断；逐条撤销与权限判定 → 剔除
    const led = readLedger(ledgerPath)
    const ledVerify = verifyLedger(led.entries)
    const deletedInDb = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle='deleted'").get()?.c ?? 0)
    if (!ledVerify.ok) {
      return {
        hits: [],
        injected: '',
        blocked: 'ledger_invalid',
        trace: { gate: 'blocked', reason: 'ledger_invalid', errors: ledVerify.errors.slice(0, 3) },
        gated: false,
      }
    }
    if (!statSafe(ledgerPath) && deletedInDb > 0) {
      return {
        hits: [],
        injected: '',
        blocked: 'no-ledger',
        trace: { gate: 'blocked', reason: 'no-ledger', deletedInDb },
        gated: false,
      }
    }
    const reduced = reduceLedger(led.entries)
    const g1Rejects = []
    const g1Ctx = { owner, scope: input.scope, nowMs: now, includeArchived: plan.includeArchived }

    // 显式引用已删条目（§16.5-8）：渲染「原始证据已删除」，不得报损坏
    const requested = Array.isArray(input.refIds) ? input.refIds : []
    const deletedMarkers = []
    if (requested.length > 0) {
      const stmt = db.prepare('SELECT id, lifecycle FROM memories WHERE id = ?')
      for (const id of requested) {
        const row = stmt.get(id)
        if (!row) deletedMarkers.push({ id, marker: '引用不存在', kind: 'missing' })
        else if (row.lifecycle === 'deleted') deletedMarkers.push({ id, marker: '原始证据已删除', kind: 'deleted' })
        else if (isUsageRevoked(reduced, id, 'recall').revoked) {
          deletedMarkers.push({ id, marker: '原始证据已撤回', kind: 'withdrawn' })
        }
      }
    }

    pool = pool.filter((row) => {
      const revocation = isUsageRevoked(reduced, row.id, 'recall')
      if (revocation.revoked) {
        g1Rejects.push({ id: row.id, reason: 'permission_denied' })
        return false
      }
      const gate = g1(row, g1Ctx)
      if (!gate.allowed) {
        g1Rejects.push({ id: row.id, reason: gate.reason.startsWith('expired') ? 'expired' : 'permission_denied' })
        return false
      }
      return true
    })

    // 语义候选补充：FTS 只认字面重合；给了 queryVector 且候选不足时，用向量找补
    // （个人记忆规模小，暴力余弦足够；§4.4 的名额与门槛仍在后面统一裁决）。
    if (Array.isArray(input.queryVector) && input.queryVector.length > 0 && pool.length < plan.poolSize) {
      try {
        const need = plan.poolSize - pool.length
        const have = new Set(pool.map((r) => r.id))
        const g1Sql =
          'SELECT * FROM memories m WHERE m.owner_id = ?'
          + " AND m.review NOT IN ('quarantined','rejected')"
          + " AND m.epistemic_axis != 'retracted'"
          + ' AND (m.valid_until IS NULL OR m.valid_until > ?)'
          + " AND m.lifecycle IN ('active','dormant'" + (plan.includeArchived ? ",'archived'" : '') + ')'
          + ' ORDER BY m.created_at DESC LIMIT ?'
        const rows = db.prepare(g1Sql).all(owner, nowIso, plan.poolSize * 8)
        const idList = rows.map((r) => r.id)
        const vecById = new Map()
        if (idList.length > 0) {
          const ph = idList.map(() => '?').join(',')
          for (const v of db.prepare(`SELECT memory_id, vec FROM memory_vectors WHERE memory_id IN (${ph})`).all(...idList)) {
            vecById.set(v.memory_id, v.vec)
          }
        }
        const floor = Number.isFinite(input.semFloor) ? input.semFloor : 0.35
        const picked = rows
          .filter((r) => !have.has(r.id) && vecById.has(r.id))
          .map((r) => ({ row: r, sem: cosine(input.queryVector, fromStored(vecById.get(r.id)) ?? []) }))
          .filter((x) => x.sem !== null && x.sem >= floor)
          .sort((a, b) => b.sem - a.sem)
          .slice(0, need)
        for (const x of picked) {
          x.row.__semOnly = x.sem
          pool.push(x.row)
        }
      } catch {
        /* 语义补充失败不阻断词法召回 */
      }
    }

    const docs = Number(db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
    const blockedKeyIds = []
    if (!kek) {
      const enc = (r) => ['title', 'gist', 'detail', 'quote'].some((k) => typeof r?.[k] === 'string' && r[k].startsWith('enc:v1:'))
      const kept = []
      for (const r of pool) { if (enc(r)) blockedKeyIds.push(r.id); else kept.push(r) }
      pool = kept
    }

    const scoredRaw = pool.map((r) => -Number(r.raw ?? 0)) // bm25 越小越好 → 取负后越大越好
    const normalizer = buildNormalizer(scoredRaw, { docs })

    // §4.3 的 I 需要「提及次数」：用 access_log 的历史计数（一次查询）
    const mentionCounts = new Map()
    try {
      const ids = pool.map((r) => r.id).filter(Boolean)
      if (ids.length > 0) {
        const ph = ids.map(() => '?').join(',')
        const rows = db
          .prepare('SELECT memory_id, COUNT(*) AS c FROM access_log WHERE memory_id IN (' + ph + ') GROUP BY memory_id')
          .all(...ids)
        for (const r of rows) mentionCounts.set(r.memory_id, Number(r.c ?? 0))
      }
    } catch {
      /* access_log 不可用时按 0 计 */
    }

    const scored = pool.map((row, i) => {
      const semOnly = row.__semOnly !== undefined
      const lex = semOnly ? 0 : normalizer.scale[i] ?? 0
      const rel = relevance({ lex, sem: null, ctx: input.contextCue ?? plan.ctx })
      const ageDays = (now - Date.parse(row.last_reinforced_at || row.created_at)) / 86_400_000
      const fresh = freshness({ ageDays, halfLifeDays: row.half_life_days ?? undefined, type: row.memory_type, pinned: row.pinned === 1 })
      // §4.3：I = clamp01(max(来源权重, 显式强调) + 0.05×min(提及,4))
      // D-030：此前「存储值优先」把这条公式整条短路，提及加成永远不生效
      const impInfo = importance({
        origin: originToImportanceKey(row.origin, row.epistemic_status),
        explicit: Number(row.importance) >= 0.9,
        mentions: mentionCounts.get(row.id) ?? 0,
      })
      // §5.3：I 是「编码时定的重要性」，存储值优先；缺失时回落到来源权重
      const I = impInfo.I
      const P = rank({ C: rel.C, A: fresh.A, I })
      const reveal = row.sensitivity === 'normal' || !SENSITIVE.has(row.sensitivity)
        ? (row.gist ?? row.title ?? '')
        : (decField(row.gist, kek) ?? '[已加密]')
      // §1.2 判据 2「会淡」：按半衰期倍数分 detail / gist / hazy；只改呈现，数据不动
      const fadeHl = Number.isFinite(Number(row.half_life_days))
        ? Number(row.half_life_days)
        : (HALF_LIFE_DAYS[row.memory_type] ?? HALF_LIFE_DAYS.semantic)
      const halflives = Number.isFinite(fadeHl) && fadeHl > 0 ? ageDays / fadeHl : 0
      const tier = row.pinned === 1 || !Number.isFinite(fadeHl)
        ? 'detail'
        : halflives <= FADE.detailHalflives
          ? 'detail'
          : halflives <= FADE.hazyHalflives
            ? 'gist'
            : 'hazy'
      const detailReveal = row.sensitivity === 'normal' || !SENSITIVE.has(row.sensitivity)
        ? (row.detail ?? reveal)
        : (decField(row.detail, kek) ?? '[已加密]')
      return {
        id: row.id,
        C: rel.C,
        A: fresh.A,
        I,
        P,
        gist: clipText(reveal, 160),
        detail: clipText(detailReveal, 400),
        fade: { tier, halflives: Number(halflives.toFixed(2)) },
        chars: clipText(tier === 'detail' ? detailReveal : reveal, 160).length,
        content_hash: row.content_hash,
        source_key: row.fact_key ?? null,
        relative_time: humanAge(Date.parse(row.created_at), now),
        reasons: [
          ...rel.missing.filter((m) => m !== 'sem' && m !== 'lex' && m !== 'all'),
          ...(impInfo.sourceMissing ? ['source_missing'] : []),
        ],
        semOnly,
        lex: rel.used.lex,
        ctx: rel.used.ctx,
        sensitivity: row.sensitivity,
        raw: row,
      }
    })

    // 向量分量（§4.3）：只有「调用方给了 queryVector」且「候选行**全部**有向量」时才启用 β；
    // 任何一条缺向量 → 记 sem_partial 并保持 β=0（不做逐行不同权重，避免排序不可解释）。
    // 必须在 selectHits 之前算完，否则门槛与名额用的是旧的 C。
    let semInfo = { enabled: false, reason: getEmbedder()?.available ? 'no_query_vector' : 'no_embedder' }
    if (Array.isArray(input.queryVector) && input.queryVector.length > 0 && scored.length > 0) {
      try {
        const ids = scored.map((s) => s.id)
        const placeholders = ids.map(() => '?').join(',')
        const rows = db
          .prepare(`SELECT memory_id, vec FROM memory_vectors WHERE memory_id IN (${placeholders})`)
          .all(...ids)
        const byId = new Map(rows.map((r) => [r.memory_id, r.vec]))
        const missing = ids.filter((id) => !byId.has(id))
        if (missing.length === 0) {
          for (const item of scored) {
            const vec = fromStored(byId.get(item.id))
            const sem = vec ? cosine(input.queryVector, vec) : null
            if (sem === null) continue
            const rel = relevance({ lex: item.semOnly ? null : item.lex, sem: Math.max(0, sem), ctx: item.ctx })
            item.sem = Number(sem.toFixed(4))
            item.C = rel.C
            item.P = rank({ C: rel.C, A: item.A, I: item.I })
          }
          semInfo = { enabled: true, dim: input.queryVector.length, candidates: ids.length }
        } else {
          semInfo = { enabled: false, reason: 'sem_partial', missing: missing.length, total: ids.length }
        }
      } catch (error) {
        semInfo = { enabled: false, reason: `sem_failed:${String(error.message).slice(0, 100)}` }
      }
    }

    const gated = input.audienceRole ? scored.filter((s) => canAccess(input.audienceRole, s.sensitivity)) : scored
    const selection = selectHits(gated, plan)
    // 空池也要有主因（§4.5：no_cue 表示「这些词没当线索」）
    if (scored.length === 0) {
      selection.rejects = g1Rejects.length > 0 ? g1Rejects : [{ id: '*', reason: 'no_cue' }]
    } else if (g1Rejects.length > 0) {
      selection.rejects = [...selection.rejects, ...g1Rejects]
    }
    let hits = selection.hits.map((h) => ({
      id: h.id,
      C: Number(h.C.toFixed(4)),
      A: Number(h.A.toFixed(4)),
      I: Number(h.I.toFixed(4)),
      P: Number(h.P.toFixed(4)),
      gist: h.gist,
      // §1.2「会淡」：命中项带上呈现场景，界面与 trace 都能看出它现在给细节还是摘要
      detail: h.detail,
      fade: h.fade,
      relative_time: h.relative_time,
      sensitivity: h.sensitivity,
      weak: Boolean(h.weak),
      // §4.3：缺失分量与「无来源」必须可追溯（D-030），命中项也要带 reasons
      reasons: Array.isArray(h.reasons) ? h.reasons : [],
    }))
    if (input.expandNeighbors === true && hits.length) {
      const seen = new Set(hits.map((h) => h.id))
      for (const h of [...hits]) {
        const row = db.prepare('SELECT id, source_ref, chunk_index FROM memories WHERE id = ?').get(h.id)
        if (!row?.source_ref || !Number.isInteger(Number(row.chunk_index))) continue
        const near = db.prepare("SELECT * FROM memories WHERE source_ref = ? AND chunk_index BETWEEN ? AND ? AND lifecycle != 'deleted' AND review NOT IN ('quarantined','rejected') LIMIT 9").all(row.source_ref, Number(row.chunk_index) - 1, Number(row.chunk_index) + 1)
        for (const x of near) {
          if (seen.has(x.id)) continue
          seen.add(x.id)
          hits.push({ id: x.id, C: 0, A: 0, I: 0, P: 0, gist: x.gist, detail: x.detail, fade: { tier: 'detail', halflives: 0 }, relative_time: '', weak: true, reasons: ['neighbor'] })
        }
      }
    }
    if (input.entityExpansion === true) {
      const seen = new Set(hits.map((h) => h.id))
      try {
        for (const x of entityMemoryRows(db, input.query, listPersons(db), { limit: 20 })) {
          if (seen.has(x.id)) continue
          seen.add(x.id)
          hits.push({ id: x.id, C: 0, A: 0, I: 0, P: 0, gist: x.gist, detail: x.detail, fade: { tier: 'detail', halflives: 0 }, relative_time: '', weak: true, reasons: ['entity'] })
        }
      } catch { /* entity 不是召回必需 */ }
    }
    if (input.hybrid === true && hits.length > 1) {
      const byId = new Map(hits.map((h) => [h.id, h]))
      hits = fuseHits({ lexical: hits }, { limit: hits.length }).map((x) => byId.get(x.id)).filter(Boolean)
    }
    if (input.keyRerank === true && hits.length > 0) {
      for (const h of hits) {
        const ks = keySentences(h.detail ?? h.gist ?? '', { limit: 3 }).map((x) => x.sentence)
        h.keySentence = ks.map((s) => ({ sentence: s, score: sentenceScore(input.query, s) })).sort((a, b) => b.score - a.score)[0] ?? null
        h.keyRank = h.keySentence?.score ?? 0
      }
      hits.sort((a, b) => (b.keyRank - a.keyRank) || (b.C - a.C))
    }
    const trace = buildTrace({ plan, stats: { ...selection.stats, quota: selection.quota, candidates: scored.length }, rejects: selection.rejects, hits })
    trace.sem = semInfo
    try {
      trace.params = getParams({ root: dataDir.root }).versions
    } catch {
      /* 参数层不可用不影响召回 */
    }

    if (input.recordAccess) {
      try {
        withTx(db, () => {
          const stmt = db.prepare('INSERT INTO access_log(id, at, memory_id, actor, access_source) VALUES(?,?,?,?,?)')
          for (const h of hits) stmt.run(ulid(now), nowIso, h.id, input.actor ?? 'agent', input.accessSource ?? 'auto_recall')
        })
      } catch {
        /* 访问记录失败不影响召回 */
      }
    }

    return { hits, injected: renderMemorySection(hits), trace, gated: false, weakSection: selection.weakSection ?? [], deletedMarkers, ...(blockedKeyIds.length ? { blocked: 'no-integrity-key', blockedIds: blockedKeyIds } : {}) }
  }

  /**
   * redact：删除 / 隔离（五态，§4.8）。
   * @param {{id:string, action?:'delete'|'quarantine', reason?:string, actor?:string,
   *          chainId?:string, scope?:string[], approvalId?:string}} input
   * @returns {{ok:boolean, status:'redacted'|'quarantined'|'blocked'|'not_found'|'failed', detail?:string}}
   */
  function redact(input = {}) {
    const { id } = input
    if (!id) return { ok: false, status: 'failed', detail: '缺少 id' }
    const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id)
    if (!row) return { ok: false, status: 'not_found', detail: '无此记忆' }
    if (row.lifecycle === 'deleted') return { ok: false, status: 'not_found', detail: '已是删除终态（幂等）' }
    if (row.owner_id !== 'owner' && input.actor !== 'admin') {
      return { ok: false, status: 'blocked', detail: 'owner 不匹配（G1 未通过）' }
    }
    const action = input.action ?? 'delete'

    if (action === 'quarantine') {
      try {
        withTx(db, () => {
          db.prepare("UPDATE memories SET review = 'quarantined' WHERE id = ?").run(id)
          db.prepare('INSERT INTO quarantine(id, at, reason, payload, status) VALUES(?,?,?,?,?)').run(
            ulid(), new Date().toISOString(), input.reason ?? 'manual', JSON.stringify({ memory_id: id }), 'pending',
          )
        })
        return { ok: true, status: 'quarantined' }
      } catch (error) {
        return { ok: false, status: 'failed', detail: error.message }
      }
    }

    // delete：清正文/索引/向量 + 写账本墓碑（不轮换 KEK）
    try {
      withTx(db, () => {
        db.prepare(
          `UPDATE memories SET lifecycle='deleted', title=NULL, gist=NULL, detail=NULL, quote=NULL,
             payload_ref=NULL, payload_hash=NULL WHERE id = ?`,
        ).run(id)
        db.prepare('DELETE FROM memory_fts WHERE memory_id = ?').run(id)
        db.prepare('DELETE FROM memory_vectors WHERE memory_id = ?').run(id)
        db.prepare('INSERT INTO memory_events(id, memory_id, at, kind, from_state, to_state, actor, note) VALUES(?,?,?,?,?,?,?,?)').run(
          ulid(), id, new Date().toISOString(), 'delete', row.lifecycle, 'deleted', input.actor ?? 'user', input.reason ?? null,
        )
      })
    } catch (error) {
      return { ok: false, status: 'failed', detail: `清理失败：${error.message}` }
    }

    const led = appendLedgerEntry(ledgerPath, {
      chainId: input.chainId ?? 'c_local',
      action: 'delete',
      id,
      domain: 'sem',
      scope: 'all',
      reason: input.reason,
      actor: input.actor ?? 'user',
    })
    if (!led.ok) return { ok: false, status: 'failed', detail: `账本写入失败：${led.error}` }
    return { ok: true, status: 'redacted' }
  }

  function health() {
    const h = dbHealth(db)
    return {
      ...h,
      backend: 'sqlite',
      counts: counts(),
      ledger: Boolean(getMeta(db, 'ledger_present', '1')),
      semCommitSeq: Number(getMeta(db, 'sem_commit_seq', '0')),
    }
  }

  /** 向量覆盖率（诊断用；没装向量提供者时 withVectors 恒为 0） */
  function vectorCoverage() {
    const total = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle != 'deleted'").get()?.c ?? 0)
    const withVectors = Number(db.prepare('SELECT COUNT(*) AS c FROM memory_vectors').get()?.c ?? 0)
    const emb = getEmbedder()
    return {
      total,
      withVectors,
      missing: Math.max(0, total - withVectors),
      provider: emb?.available ? emb.modelId : null,
      model: emb?.available ? emb.modelId + '@' + String(emb.modelSha256 ?? '').slice(0, 12) : null,
      reason: emb?.available ? null : emb?.reason ?? 'no_embedder',
    }
  }

  /**
   * 补算缺失向量（异步）。只处理未删除的条目；正文先脱敏再嵌入（§12.6）。
   * @param {{limit?:number, scrub?:boolean}} [opts]
   */
  async function backfill(opts = {}) {
    const emb = getEmbedder()
    if (!emb?.available) return { ok: false, reason: emb?.reason ?? 'no_embedder', embedded: 0, ...vectorCoverage() }
    const limit = Math.min(Math.max(1, opts.limit ?? 50), 500)
    const rows = db
      .prepare(
        'SELECT m.id, m.title, m.gist, m.detail FROM memories m'
          + ' LEFT JOIN memory_vectors v ON v.memory_id = m.id'
          + " WHERE v.memory_id IS NULL AND m.lifecycle != 'deleted'"
          + ' ORDER BY m.created_at DESC LIMIT ?',
      )
      .all(limit)
    const model = emb.modelId + '@' + String(emb.modelSha256 ?? '').slice(0, 12)
    let embedded = 0
    for (const r of rows) {
      const title = decField(r.title, kek) ?? ''
      const gist = decField(r.gist, kek) ?? ''
      const detail = decField(r.detail, kek) ?? ''
      const raw = (title + ' ' + gist + ' ' + detail).trim()
      const text = opts.scrub === false ? raw : scrubForIndex(raw)
      const vec = await emb.embedOne(text, { kind: 'doc' })
      if (!vec) continue
      db.prepare(
        'INSERT INTO memory_vectors(memory_id, dim, vec, model, created_at) VALUES(?,?,?,?,?)'
          + ' ON CONFLICT(memory_id) DO UPDATE SET dim=excluded.dim, vec=excluded.vec, model=excluded.model, created_at=excluded.created_at',
      ).run(r.id, vec.length, toBlob(vec), model, new Date().toISOString())
      embedded += 1
    }
    return { ok: true, embedded, scanned: rows.length, ...vectorCoverage() }
  }

  return { encode, recall, redact, health, counts, backfill, vectorCoverage, redactDecode: (v) => decField(v, kek) }
}

export const __internals = { encField, decField, scrubForIndex, SENSITIVE }
