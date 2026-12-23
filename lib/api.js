/**
 * 装配层：14 个内部方法 + 回合流程（§3.4 的 18 步）。
 *
 * 设计依据：v4.0 §3.4（请求顺序）、§13.1（14 个内部方法；接口版本 mind/4）、
 * §13.2（不返回裸布尔；成功/失败形状统一）、§13.3（幂等：同 key 同结果）、
 * §13.4（trace_id 贯穿）、附录 A（方法签名）。
 *
 * 约束：
 * - 每个方法都要先过参数校验，再动数据；失败一律 `MindError`。
 * - 模型调用与输出校验（步骤 14–15）由调用方注入，本层不内置模型。
 * - 写权由 `sys/lock` 决定：只读模式下写方法直接拒绝。
 */

import fs from 'node:fs'
import path from 'node:path'
import { ensureLayout, layout, resolveHome } from './sys/paths.js'
import { acquire } from './sys/lock.js'
import { openAndMigrate, closeDatabase, getMeta, setMeta, withTx } from './db/db.js'
import { getKek, getDigestKey, keysStatus } from './crypto/keys.js'
import { createSemanticStore } from './sem/store.js'
import { checkWriteGate } from './memory/level-gate.js'
import { importDialogue as importDialogueText } from './import/dialogue.js'
import { protectIfImportant } from './memory/protection.js'
import { requireEvidence } from './memory/evidence.js'
import { writePayload, readPayload, deletePayload } from './crypto/payload.js'
import { handleAllowIntent } from './channels/allow-intent.js'
import { renderMemorySection } from './sem/recall.js'
import { enqueue as queueEnqueue, commit as queueCommit, fail as queueFail, duePending, queueCounts, scanAfterRestart as scanQueueAfterRestart } from './sem/queue.js'
import { query as semQuery, correct as semCorrect, forget as semForget, restore as semRestore, consolidate as semConsolidate, maintain as semMaintain, reauthorize as semReauthorize, withdraw as semWithdraw } from './sem/lifecycle.js'
import { capture } from './self/capture.js'
import { catchUp, summarize, verifyProjection } from './self/projection.js'
import { refreshStage, cachedStage, collectGateEvidence } from './self/growth.js'
import { readEvents, appendEvent, scanIntegrity } from './self/eventlog.js'
import { deriveMood, expressionOf, moodLine } from './self/mood.js'
import { makePromise, settlePromise, openPromises, listPromises, promiseSummary, promiseLine } from './self/promises.js'
import { runImport } from './port/import.js'
import { createPresenceRunner } from './presence/runner.js'
import { scanOrphans, repairOrphans } from './self/recovery.js'
import { ensureOwner } from './self/persons.js'
import { ensureAutoBackup } from './port/backup.js'
import { ledgerHeads } from './self/ledger.js'
import { recordTrace } from './sys/traces.js'
import { canonicalHash } from './util/hash.js'
import { appendAnchor } from './freshness/sources.js'
import { createL2Client } from './freshness/l2/client.js'
import { enqueue as enqueuePending, drainPending, readPending } from './freshness/l2/pending.js'
import { ledgerHeads as _ledgerHeads } from './self/ledger.js'
import { initTraits, getTraits, driftTrait, setInjection, personalityScore, injectionWeights, canInject } from './persona/traits.js'
import { derivePersonaViews, foldOlderBeliefs, loadJudgements } from './persona/claims.js'
import { assemble, buildPersonaDoc } from './persona/assemble.js'
import { proposeChange, commitChange } from './persona/self-change.js'
import { reviewGrowth } from './persona/growth.js'
import { runMemoryRepairCycle } from './sem/quality.js'
import { computeEnergy, lastActionOf, conversationTally } from './presence/energy.js'
import { appendSystemEvent } from './archive/system-events.js'
import { planDay, canWake, effectiveQuota, checkWakeWording } from './presence/schedule.js'
import { readConsent, shouldAsk, markAsked, resolveConsent, stopProactive, consentViolations } from './presence/consent.js'
import { notesForDisplay, addNote, advanceNote, removeNote, dueAppointments, addAppointment, markAppointment, clearAppointments } from './presence/notes.js'
import { reserveQuota, commitQuota, releaseQuota, recordSkip, skipAppointment, reconcileReservations } from './presence/delivery.js'
import { decide as guardDecide, stripInstructions, redactSecrets, asDataBlock, guardTrace } from './safety/guard.js'
import { decideEgress, g2, buildBinding, checkApproval } from './safety/privacy.js'
import { runSelfCheck, selfCheckLine } from './port/selfcheck.js'
import { diagnose, formatHuman } from './port/diagnostics.js'
import { BACKUP_FORMAT } from './port/backup.js'
import { MindError, ok, fail } from './errors.js'
import { auditStateValues } from './db/state-enums.js'
import { INTERFACE_VERSION, BUDGET, VERSIONS } from './constants.js'
import { ulid } from './util/ids.js'
import { noteOpenLoop } from './self/openloops.js'
import { noteSafety } from './self/safety.js'
import { nowMs as clock, localDate } from './util/time.js'
import { readJsonLines } from './util/atomic.js'
import { createMetrics } from './ops/metrics.js'
import { createJobRunner } from './jobs/runner.js'

/** 方法清单（§13.1 的 14 个 + D-014 新增的 2 个；顺序即文档顺序） */
export const METHODS = Object.freeze([
  'memory.remember',
  'memory.import',
  'memory.onboard',
  'memory.recall',
  'memory.correct',
  'memory.forget',
  'memory.restore',
  'memory.query',
  'memory.consolidate',
  'memory.maintain',
  'memory.withdraw',
  'memory.reauthorize',
  'persona.get',
  'persona.refresh',
  'presence.status',
  'presence.set',
  'self.promise',
  'self.promises',
  'self.settlePromise',
  'self.propose',
  'self.commit',
  'self.report',
  'health',
])

/**
 * 创建一个 mind 实例（进程内单例）。
 * @param {{
 *   dataDir?:string, keystore?:string, tz?:string, coreId?:string,
 *   readOnly?:boolean, acquireLock?:boolean, nowMs?:number, model?:{complete:Function}
 * }} opts
 */
export function createMind(opts = {}) {
  const resolved = opts.dataDir ? { dir: path.resolve(opts.dataDir), source: 'explicit' } : resolveHome()
  const dataDir = ensureLayout(resolved.dir)
  const keystore = opts.keystore
  const tz = opts.tz ?? process.env.DSH_MIND_TZ ?? 'Asia/Hong_Kong'
  const anchorPath = opts.anchorPath ?? null
  let l2 = opts.l2 && opts.l2.baseUrl
    ? createL2Client({ baseUrl: opts.l2.baseUrl, pinnedPublicKeyB64: opts.l2.publicKeyB64 })
    : null
  let l2Bindings = l2 ? { core: opts.l2.core ?? 'core_local', boot: opts.l2.boot ?? 'boot_local', version: opts.l2.version ?? INTERFACE_VERSION } : null

  const db = openAndMigrate({ file: dataDir.db, dataDir: dataDir.root, readOnly: Boolean(opts.readOnly) })
  const metrics = createMetrics({ now: () => clock() })
  let jobs = null
  if (!opts.readOnly) {
    try {
      jobs = createJobRunner({ db, owner: opts.jobOwner ?? 'mind', now: () => clock(), metrics })
    } catch {
      jobs = null
    }
  }
  // §10.7-1：启动扫描事件流完整性（缺口/重复/乱序/尾行截断）；结果进状态，不自动修
  let startupIntegrity = null
  try {
    startupIntegrity = scanIntegrity(layout(dataDir.root).events)
  } catch (error) {
    startupIntegrity = { ok: false, error: String(error.message ?? error) }
  }
  // §16.5-4：重启扫描只统计 / 标记过期，**不自动续跑**（避免重放副作用）
  if (!opts.readOnly) {
    try {
      scanQueueAfterRestart(db, { nowMs: Number(opts.nowMs) || Date.now() })
    } catch {
      /* 扫描失败不影响启动 */
    }
  }
  // P0-5：owner 建档（幂等；只读模式不写）
  if (!opts.readOnly) {
    try {
      ensureOwner(db, { nowMs: Number(opts.nowMs) || Date.now() })
    } catch {
      /* 建档失败不阻断启动 */
    }
  }

  // 自动备份（§10.1）：宿主显式开启才做；默认 L0，不假装有外部锚点
  if (!opts.readOnly && opts.autoBackup === true) {
    try {
      ensureAutoBackup({ dataDir: dataDir.root, nowMs: Number(opts.nowMs) || Date.now() })
    } catch {
      /* 备份失败不阻断启动 */
    }
  }

  // 首次运行生成密钥（§5.10：KEK 在数据目录之外；只读模式不创建）
  const initKeys = opts.initKeys !== false && !opts.readOnly
  const kekStatus = keysStatus({ ksDir: keystore })
  const kek = (() => {
    try {
      if (!kekStatus.kek && !initKeys) return null
      return getKek({ ksDir: keystore, dataDir: dataDir.root })
    } catch {
      return null
    }
  })()
  const digestKey = (() => {
    try {
      if (!keysStatus({ ksDir: keystore }).digest && !initKeys) return null
      return getDigestKey({ ksDir: keystore, dataDir: dataDir.root })
    } catch {
      return null
    }
  })()

  const lock = opts.readOnly || opts.acquireLock === false
    ? { ok: false, mode: 'readonly', reason: '未请求写权', release: () => {}, guard: () => ({ ok: false, reason: '只读' }), stopHeartbeat: () => {} }
    : acquire(dataDir.root, { coreId: opts.coreId })

  // 向量提供者：异步初始化（createMind 保持同步）。口径②：没装 onnxruntime 就优雅降级为 β=0。
  let embedder = null
  let embedderTried = false
  async function initEmbedding() {
    if (embedderTried) return embedder
    embedderTried = true
    if (opts.embedding?.enabled === false) return null
    try {
      const { createOnnxEmbedder } = await import('./sem/embedding.js')
      embedder = await createOnnxEmbedder({
        modelDir: opts.embedding?.modelDir,
        runtimePath: opts.embedding?.runtimePath,
      })
    } catch (error) {
      embedder = null
      embeddingError = error.message
    }
    return embedder
  }
  let embeddingError = null

  const store = createSemanticStore({ dataDir: dataDir.root, db, kek, digestKey, tz, getEmbedder: () => embedder })

  // B+：先落加密载荷 + 持久队列，短等写入；成功才回“记住了”，超时回“正在记”。
  let encodeTimer = null
  const encodeResults = new Map()
  async function runEncodeJob(row) {
    let ref = null
    let jobOpts = {}
    try { const j = JSON.parse(row.payload_json); ref = j?.ref ?? null; jobOpts = j?.opts ?? {} } catch { ref = null }
    if (!ref) { queueFail(db, row.id, { reason: 'missing_payload_ref', nowMs: Date.now() }); return { ok: false, reason: 'missing_payload_ref' } }
    const p = readPayload({ dataDir: dataDir.root, ref, kek, digestKey })
    if (!p.ok) { queueFail(db, row.id, { reason: p.reason ?? 'payload_unreadable', nowMs: Date.now() }); return { ok: false, reason: p.reason ?? 'payload_unreadable' } }
    const r = store.encode({ ...jobOpts, text: p.text, sensitivity: jobOpts.sensitivity ?? 'personal', explicit: true, nowMs: Date.now() })
    if (!r.ok) { queueFail(db, row.id, { reason: r.reason ?? 'encode_failed', nowMs: Date.now() }); return { ok: false, reason: r.reason ?? 'encode_failed', data: r } }
    encodeResults.set(row.id, r.data ?? r)
    try { protectIfImportant(db, r.data?.id ?? r.id, { importance: jobOpts.importance, nowMs: Date.now() }) } catch { /* ignore */ }
    queueCommit(db, row.id, { nowMs: Date.now() })
    try { deletePayload(dataDir.root, ref) } catch { /* ignore */ }
    return { ok: true, data: r }
  }
  async function drainEncodeJobs({ limit = 10, nowMs = Date.now() } = {}) {
    const rows = duePending(db, { nowMs, limit }).filter((x) => x.kind === 'encode')
    const out = []
    for (const row of rows) out.push({ id: row.id, ...(await runEncodeJob(row)) })
    return { ok: true, ran: out.length, results: out }
  }
  function encodeJobState(id) {
    try { return db.prepare('SELECT id, state, attempts, last_error FROM candidate_queue WHERE id = ?').get(String(id)) ?? null } catch { return null }
  }
  async function rememberAsync(args = {}, { timeoutMs = 150 } = {}) {
    if (opts.readOnly) return { ok: false, reason: 'READONLY' }
    const gate = checkWriteGate({ level: args.memoryLevel ?? args.level ?? 'contextual', reviews: args.reviews ?? process.env.DSH_MIND_REVIEWS })
    if (!gate.ok) return { ok: false, state: 'rejected', reason: 'REVIEW_REQUIRED', missing: gate.missing }
    if (!args.text || !String(args.text).trim()) return { ok: false, reason: 'MISSING_FIELD' }
    const w = writePayload({ dataDir: dataDir.root, text: String(args.text), sensitivity: args.sensitivity ?? 'personal', kek, digestKey })
    if (!w.ok) return { ok: false, reason: 'PAYLOAD_WRITE_FAILED', error: w.error }
    const quote = args.quote && String(args.text).includes(String(args.quote)) ? args.quote : undefined
    const q = queueEnqueue(db, { turnId: args.idempotencyKey ?? ('enc_' + Date.now()), kind: 'encode', payload: { ref: w.payload_ref, opts: { gist: args.gist, quote, factKey: args.factKey, value: args.value, person: args.person, salience: args.salience, importance: args.importance, memoryLevel: args.memoryLevel ?? args.level ?? 'contextual', sensitivity: args.sensitivity ?? 'personal' } }, nowMs: Date.now() })
    if (!q.ok) { try { deletePayload(dataDir.root, w.payload_ref) } catch { /* ignore */ } return { ok: false, reason: q.reason } }
    if ((Number(timeoutMs) || 150) >= 100) setTimeout(() => { drainEncodeJobs({ limit: 10 }).catch(() => {}) }, 0).unref?.()
    const deadline = Date.now() + Math.max(10, Number(timeoutMs) || 150)
    while (Date.now() < deadline) {
      const st = encodeJobState(q.id)
      if (st?.state === 'committed') { const data = encodeResults.get(q.id) ?? null; const excerpt = String(args.text ?? '').trim().slice(0, 40); const at = new Date().toISOString(); const receipt = data ? { sentence: `我记住了：${excerpt}（${at.slice(0, 16).replace('T', ' ')}）`, excerpt, at, first: false, id: data.id } : { sentence: '我记住了。', state: 'persisted' }; if (data && !data.receipt) data.receipt = receipt; return { ok: true, state: 'persisted', committed: true, jobId: q.id, data, receipt } }
      if (st?.state === 'failed' || st?.state === 'rejected') return { ok: false, state: 'failed', jobId: q.id, reason: st.last_error ?? st.state }
      await new Promise((r) => setTimeout(r, 10))
    }
    return { ok: true, state: 'recording', jobId: q.id, receipt: { sentence: '正在记……', state: 'recording' } }
  }
  function startEncodeTimer() {
    if (opts.readOnly || encodeTimer) return
    encodeTimer = setInterval(() => { drainEncodeJobs({ limit: 10 }).catch(() => {}) }, 1000)
    encodeTimer.unref?.()
  }
  startEncodeTimer()

  const canWrite = lock.mode === 'write'
  // 首次运行初始化 19 维特质（幂等；只读模式不动）
  if (canWrite && opts.initTraits !== false) {
    try {
      initTraits(db)
    } catch {
      /* 初始化失败不阻断启动，由自检暴露 */
    }
  }

  function requireWrite(op) {
    if (!canWrite) {
      throw new MindError('POLICY_DENIED', 'SCOPE_DENIED', {
        message: `${op} 需要写权：${lock.reason}`,
      })
    }
  }

  function traceId() {
    return ulid()
  }

  function instrumentOp(name, fn) {
    return function instrumented(...args) {
      const stop = metrics.startTimer(`${name}.duration_ms`)
      let out
      try {
        out = fn.apply(this, args)
      } catch (error) {
        metrics.inc(name, 1, { result: 'error' })
        stop()
        throw error
      }
      if (out && typeof out.then === 'function') {
        return out.then(
          (value) => { metrics.inc(name, 1, { result: 'ok' }); stop(); return value },
          (error) => { metrics.inc(name, 1, { result: 'error' }); stop(); throw error },
        )
      }
      const failed = out && out.ok === false
      metrics.inc(name, 1, { result: failed ? 'error' : 'ok' })
      stop()
      return out
    }
  }

  // ── 14 方法 ────────────────────────────────────────────────
  const memory = {
    importDialogue(args = {}) {
      return importDialogueText({ memory: { remember: (a) => this.remember(a, {}) } }, args)
    },
    /** 记住：L-Sem 写入（经 G-Write） */
    remember(args = {}, ctx = {}) {
      requireWrite('memory.remember')
      const gate = checkWriteGate({ level: args.memoryLevel ?? args.level ?? 'contextual', reviews: args.reviews ?? process.env.DSH_MIND_REVIEWS })
      if (!gate.ok) throw new MindError('POLICY_DENIED', null, { message: '记忆层需要复核：' + gate.missing.join(','), details: gate })
      const ev = requireEvidence(args)
      if (!ev.ok) throw new MindError('POLICY_DENIED', null, { message: '证据不足：需要来源与引用', details: ev })
      if (!args.text) throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: '缺少 text' })
      const scopeType = args.scopeType ?? (args.sessionId ? 'session' : undefined)
      const scopeId = args.scopeId ?? args.sessionId
      const res = store.encode({ ...args, scopeType, scopeId, explicit: args.explicit ?? true, nowMs: args.nowMs ?? clock() })
      if (!res.ok) {
        throw new MindError(res.reason ?? 'VALIDATION_ERROR', null, { message: res.error, details: res })
      }
      if (res.quarantined) return ok({ accepted: false, quarantined: true, id: res.id, reason: res.reason }, ctx.traceId)
      try { protectIfImportant(db, res.id, { importance: args.importance, nowMs: args.nowMs ?? clock() }) } catch { /* ignore */ }
      try {
        catchUp(db, dataDir.events)
      } catch {
        /* 投影失败不回滚真源 */
      }
      // §8.2 可核对回执：内容必须来自**真实写入结果**（失败路径不会走到这里）。
      // 首次成功写入带 first:true，方便上层只在那一次显示"我记住了"。
      let receipt = null
      if (args.receipt !== false) {
        try {
          const count = Number(db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
          const excerpt = String(args.quote ?? args.text ?? '').trim().slice(0, 40)
          const at = new Date(args.nowMs ?? clock()).toISOString()
          receipt = { sentence: `我记住了：${excerpt}（${at.slice(0, 16).replace('T', ' ')}）`, excerpt, at, first: count <= 1, id: res.id }
        } catch {
          receipt = null
        }
      }
      return ok({ accepted: true, state: 'committed', committed: true, id: res.id, merged: Boolean(res.merged), superseded: res.superseded ?? null, commit_seq: res.commitSeq, receipt }, ctx.traceId)
    },

    /** B+：入加密载荷 + 持久队列；短等写入，成功回 persisted，超时回 recording。 */
    rememberAsync(args = {}, opts2 = {}) { return rememberAsync(args, { timeoutMs: opts2.timeoutMs ?? args.timeoutMs }) },
    drainEncodeJobs(args = {}) { return drainEncodeJobs(args) },

    /**
     * §8 导入（A / B1 / B2）。只写起点材料与待审候选，不写配置、不带成长结果。
     * @returns 导入报告（读入/跳过条数、seed 片段、候选、丢弃原因分布、未迁移清单）
     */
    async import(args = {}, ctx = {}) {
      requireWrite('memory.import')
      const res = await runImport({
        dataDir: dataDir.root,
        db,
        mode: args.mode,
        text: args.text,
        preview: args.preview === true,
        localFallback: args.localFallback === true,
        acknowledgeExternal: args.acknowledgeExternal,
        distiller: args.distiller,
        distillerUrl: args.distillerUrl ?? process.env.DSH_MIND_DISTILL_URL,
        distillerApiKey: args.distillerApiKey ?? process.env.DSH_MIND_DISTILL_KEY,
        memory: { remember: (a) => this.remember(a, ctx) },
        nowMs: args.nowMs ?? clock(),
      })
      if (!res.ok) {
        return {
          ok: false,
          data: res.report ?? null,
          error: {
            code: 'VALIDATION_ERROR',
            reason_code: res.reason ?? 'IMPORT_FAILED',
            message: res.report?.note ?? res.reason ?? '导入失败',
            retryable: false,
          },
          trace_id: ctx.traceId ?? null,
        }
      }
      return ok({ ...(res.report ?? {}), outcome: res.outcome ?? 'imported' }, ctx.traceId)
    },

    /**
     * §8.1 首启三件事里的「起名 / 称呼」：只写用户配置与审计事件，
     * 不冒充她自己的 utterance，也不增加她的自主判断计数。
     */
    onboard(args = {}, ctx = {}) {
      requireWrite('memory.onboard')
      const name = String(args.name ?? '').trim()
      const address = String(args.address ?? '').trim()
      if (!name && !address) throw new MindError('VALIDATION_ERROR', null, { message: 'name 与 address 至少给一个' })
      const at = new Date(args.nowMs ?? clock()).toISOString()
      const f = path.join(dataDir.root, 'identity.json')
      let cur = {}
      try {
        if (fs.existsSync(f)) cur = JSON.parse(fs.readFileSync(f, 'utf8')) ?? {}
      } catch {
        cur = {}
      }
      const next = { version: 1, name: name || cur.name || null, address: address || cur.address || null, setAt: at }
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, JSON.stringify(next, null, 2) + '\n')
      appendEvent(layout(dataDir.root).events, {
        type: 'system_audit',
        source: 'user',
        session_id: 'sess_onboard',
        note: `onboard:${[name ? 'name' : '', address ? 'address' : ''].filter(Boolean).join('+')}`.slice(0, 200),
        created_at: at,
      })
      return ok({ name: next.name, address: next.address, setAt: at, writtenBy: 'user' }, ctx.traceId)
    },

    /** 召回：只读，但要过账本与 G1 */
    recall(args = {}, ctx = {}) {
      const res = store.recall({ ...args, nowMs: args.nowMs ?? clock(), tz })
      if (res.blocked) {
        return { ok: false, data: null, error: { code: 'POLICY_DENIED', reason_code: 'SCOPE_DENIED', message: `召回被阻断：${res.blocked}`, retryable: false }, trace_id: ctx.traceId ?? null }
      }
      return ok({ hits: res.hits, injected: res.injected, trace: res.trace, weak: res.weakSection ?? [], deletedMarkers: res.deletedMarkers ?? [] }, ctx.traceId)
    },

    /** 语义召回（异步）：先算查询向量，再走带 sem 分量的召回；无向量提供者时如实失败，不假装 */
    async recallSemantic(args = {}, ctx = {}) {
      const emb = await initEmbedding()
      if (!emb?.available) {
        return {
          ok: false,
          data: null,
          error: {
            code: 'MODEL_UNAVAILABLE',
            reason_code: 'PROVIDER_CONNECTION_REFUSED',
            message: `向量提供者不可用：${emb?.reason ?? embeddingError ?? 'no_embedder'}（本次不给 A 级召回质量）`,
            retryable: false,
          },
          trace_id: ctx.traceId ?? null,
        }
      }
      const qv = await emb.embedOne(String(args.query ?? ''), { kind: 'query' })
      if (!qv) {
        return {
          ok: false,
          data: null,
          error: { code: 'MODEL_OUTPUT_INVALID', reason_code: 'PROVIDER_OUTPUT_UNPARSABLE', message: '查询向量计算失败', retryable: true },
          trace_id: ctx.traceId ?? null,
        }
      }
      const res = store.recall({ ...args, nowMs: args.nowMs ?? clock(), tz, queryVector: qv })
      if (res.blocked) {
        return { ok: false, data: null, error: { code: 'POLICY_DENIED', reason_code: 'SCOPE_DENIED', message: `召回被阻断：${res.blocked}`, retryable: false }, trace_id: ctx.traceId ?? null }
      }
      return ok(
        {
          hits: res.hits,
          injected: res.injected,
          trace: res.trace,
          weak: res.weakSection ?? [],
          deletedMarkers: res.deletedMarkers ?? [],
          queryVectorDim: qv.length,
        },
        ctx.traceId,
      )
    },

    correct(args = {}, ctx = {}) {
      requireWrite('memory.correct')
      const res = semCorrect(db, { ...args, dataDir: dataDir.root, nowMs: args.nowMs ?? clock() })
      if (!res.ok) throw new MindError(res.code ?? 'VALIDATION_ERROR', null, { message: res.reason })
      catchUp(db, dataDir.events)
      return ok({ old_id: res.oldId, new_id: res.newId, status: res.status }, ctx.traceId)
    },

    forget(args = {}, ctx = {}) {
      requireWrite('memory.forget')
      if (!String(args.id ?? '').trim()) throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: 'forget 需要 id' })
      const res = semForget(db, { ...args, dataDir: dataDir.root, nowMs: args.nowMs ?? clock() })
      // L1：删除必须立刻对外锚定，否则「本地知道删了」无法证明（§16.5-17）
      if (res.outcome === 'deleted' && l2) {
        try {
          const { items } = readJsonLines(dataDir.ledger)
          const heads = ledgerHeads(items.filter((e) => e && e.chain_id && Number.isSafeInteger(e.seq)))
          const q = enqueuePending(dataDir.root, { kind: 'delete', id: args.id, heads, reason: args.reason, at: args.nowMs ?? clock() })
          res.sync = 'pending_sync'
          res.sync_key = q.record.key
          res.pending = q.pending
        } catch (error) {
          res.sync = 'pending_sync'
          res.sync_error = error.message
        }
      }
      if (res.outcome === 'deleted' && anchorPath) {
        try {
          const { items } = readJsonLines(dataDir.ledger)
          appendAnchor(anchorPath, ledgerHeads(items.filter((e) => e && e.chain_id && Number.isSafeInteger(e.seq))))
        } catch (error) {
          res.anchor_error = error.message
        }
      }
      return ok(res, ctx.traceId)
    },

    restore(args = {}, ctx = {}) {
      requireWrite('memory.restore')
      const res = semRestore(db, { ...args, nowMs: args.nowMs ?? clock() })
      return ok(res, ctx.traceId)
    },

    /** 撤回（不是删除）：写账本 revoke，可被显式再授权解除 */
    withdraw(args = {}, ctx = {}) {
      requireWrite('memory.withdraw')
      if (!String(args.id ?? '').trim()) throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: 'withdraw 需要 id' })
      const res = semWithdraw(db, { ...args, dataDir: dataDir.root, nowMs: args.nowMs ?? clock() })
      if (res.outcome === 'withdrawn' && l2) {
        try {
          const { items } = readJsonLines(dataDir.ledger)
          const heads = ledgerHeads(items.filter((e) => e && e.chain_id && Number.isSafeInteger(e.seq)))
          const q = enqueuePending(dataDir.root, { kind: 'revoke', id: args.id, heads, reason: args.reason, at: args.nowMs ?? clock() })
          res.sync = 'pending_sync'
          res.sync_key = q.record.key
          res.pending = q.pending
        } catch (error) {
          res.sync = 'pending_sync'
          res.sync_error = error.message
        }
      }
      if (res.outcome === 'withdrawn' && anchorPath) {
        try {
          const { items } = readJsonLines(dataDir.ledger)
          appendAnchor(anchorPath, ledgerHeads(items.filter((e) => e && e.chain_id && Number.isSafeInteger(e.seq))))
        } catch { /* 锚点失败不阻断撤回本身 */ }
      }
      return ok(res, ctx.traceId)
    },

    /** 再授权：只解除显式引用的撤回 */
    reauthorize(args = {}, ctx = {}) {
      requireWrite('memory.reauthorize')
      if (!String(args.id ?? '').trim()) throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: 'reauthorize 需要 id' })
      const res = semReauthorize(db, { ...args, dataDir: dataDir.root, nowMs: args.nowMs ?? clock() })
      return ok(res, ctx.traceId)
    },

    query(args = {}, ctx = {}) {
      return ok(semQuery(db, args), ctx.traceId)
    },

    consolidate(args = {}, ctx = {}) {
      requireWrite('memory.consolidate')
      return ok(semConsolidate(db, { ...args, nowMs: args.nowMs ?? clock() }), ctx.traceId)
    },

    maintain(args = {}, ctx = {}) {
      requireWrite('memory.maintain')
      const now = args.nowMs ?? clock()
      const res = semMaintain(db, { nowMs: now, dataDir: dataDir.root })
      return ok(res, ctx.traceId)
    },
  }

  for (const name of ['remember', 'recall', 'recallSemantic', 'correct', 'forget', 'restore', 'query', 'consolidate', 'maintain', 'withdraw', 'reauthorize']) {
    if (typeof memory[name] === 'function') memory[name] = instrumentOp(`memory.${name}`, memory[name])
  }

  const persona = {
    /** 读人格视图（含派生实体与预算状态） */
    get(args = {}, ctx = {}) {
      const traits = getTraits(db)
      const views = derivePersonaViews(db)
      const stage = cachedStage(db)
      const doc = buildPersonaDoc({
        identity: args.identity,
        rules: views.rules,
        scars: views.scars,
        stances: views.assembleStances,
        traits,
        budget: args.budget,
      })
      return ok(
        {
          traits,
          injection: { ...injectionWeights(traits), score: personalityScore(traits) },
          stances: views.stances,
          assemble_stances: views.assembleStances,
          rules: views.rules,
          scars: { core: views.scars.core, total: views.scars.total },
          stage,
          doc: { text: doc.text, chars: doc.chars, budget: doc.budget, ok: doc.ok, dropped: doc.dropped, note: doc.note },
          views_stats: views.stats,
        },
        ctx.traceId,
      )
    },

    /** 重算派生：成长阶段 + 投影 */
    refresh(args = {}, ctx = {}) {
      requireWrite('persona.refresh')
      const now = args.nowMs ?? clock()
      const proj = catchUp(db, dataDir.events)
      const events = readEvents(dataDir.events).events
      const elapsedDays = events.length ? (now - Date.parse(events[0].created_at)) / 86_400_000 : 0
      const stage = refreshStage(db, events, { elapsedDays })
      const traits = getTraits(db)
      const views = derivePersonaViews(db)
      return ok({ projection: proj, stage, traits_count: Object.keys(traits).length, views_stats: views.stats, elapsed_days: Number(elapsedDays.toFixed(1)) }, ctx.traceId)
    },
  }

  const presence = {
    status(args = {}, ctx = {}) {
      const now = args.nowMs ?? clock()
      const events = readEvents(dataDir.events).events
      const { lastActionMs } = lastActionOf(events)
      const tally = conversationTally(events)
      const consent = readConsent(db)
      const stage = cachedStage(db)
      const materials = args.materials ?? {}
      const energy = computeEnergy({ stage: stage.current, nowMs: now, lastActionMs, materials, spokeCount: tally.spoke, heardCount: tally.heard })
      const local = localDate(now, tz)
      const turnsToday = Number(getMeta(db, `presence.turns.${local}`, '0'))
      const silentToday = Number(getMeta(db, `presence.silent.${local}`, '0'))
      const lastWake = Number(getMeta(db, 'presence.last_wake_ms', '0')) || null
      const quota = effectiveQuota({ consecutiveSilent: silentToday, dailyQuota: Number(getMeta(db, 'presence.daily_quota', String(8))) })
      const gate = canWake({
        nowMs: now,
        tz,
        dailyQuota: quota.quota,
        turnsToday,
        silentToday,
        lastWakeMs: lastWake,
        lastTurnAt: Number(getMeta(db, 'presence.last_turn_ms', '0')) || null,
        consent: consent.status,
        emergencyStop: consent.emergencyStop,
        materials: Number(args.materialScore ?? 0),
      })
      return ok(
        {
          energy,
          consent: { ...consent, violations: consentViolations(db) },
          quota,
          gate,
          notes: notesForDisplay(dataDir.root, { emergencyStop: consent.emergencyStop }),
          appointments: dueAppointments(dataDir.root, { nowMs: now }),
          wake_window: args.window ?? null,
        },
        ctx.traceId,
      )
    },

    set(args = {}, ctx = {}) {
      requireWrite('presence.set')
      const now = args.nowMs ?? clock()
      const actions = []
      if (args.consentDecision) {
        const r = resolveConsent(db, args.consentDecision, { nowMs: now })
        actions.push({ consent: r })
        if (args.consentDecision === 'declined') {
          clearAppointments(dataDir.root)
          actions.push({ appointments_cleared: true })
        }
      }
      if (args.stop === true) {
        actions.push({ stop: stopProactive(db, { nowMs: now }) })
        clearAppointments(dataDir.root)
      }
      if (args.note) actions.push({ note: addNote(dataDir.root, { ...args.note, nowMs: now }) })
      if (args.advanceNoteId) actions.push({ advance: advanceNote(dataDir.root, args.advanceNoteId, args.advanceBy ?? 1) })
      if (args.removeNoteId) actions.push({ removed: removeNote(dataDir.root, args.removeNoteId) })
      if (args.appointment) actions.push({ appointment: addAppointment(dataDir.root, { ...args.appointment, nowMs: now, consentEpoch: readConsent(db).epoch }) })
      if (args.appointmentId && args.appointmentStatus) actions.push({ marked: markAppointment(dataDir.root, args.appointmentId, args.appointmentStatus) })
      if (args.dailyQuota != null) {
        setMeta(db, 'presence.daily_quota', String(Math.max(0, Number(args.dailyQuota))))
        actions.push({ dailyQuota: Number(args.dailyQuota) })
      }
      return ok({ actions }, ctx.traceId)
    },
  }

  // ── 在场运行循环（§7）：把日程/劲儿/同意真正驱动起来 ──────────
  let presenceRunner = null
  let presenceRunnerKey = null

  function presenceMaterialSource() {
    const fn = opts.presence?.materials
    if (typeof fn === 'function') return fn()
    // 默认材料：只有「有进展的便条」算材料（§7.5：没有材料就不开口）
    try {
      const notes = notesForDisplay(dataDir.root, { emergencyStop: readConsent(db).emergencyStop }).items
      const pending = notes.filter((n) => typeof n.display === 'string' && /第\s*\d+\s*天/.test(n.display))
      return { echo: pending.length > 0 ? 1 : 0 }
    } catch {
      return {}
    }
  }

  function getPresenceRunner(nowMsForKey) {
    const intentKey = `${kek ? 'k' : 'n'}|${opts.presence?.model ? 'm' : '-'}|${opts.presence?.deliver ? 'd' : '-'}`
    if (presenceRunner && presenceRunnerKey === intentKey) return presenceRunner
    presenceRunnerKey = intentKey
    presenceRunner = createPresenceRunner({
      io: {
        getMeta: (k, d) => getMeta(db, k, d),
        setMeta: (k, v) => setMeta(db, k, v),
        appendSilent: (reason, atMs) => {
          appendEvent(dataDir.events, {
            type: 'system_audit',
            source: 'system',
            session_id: 'sess_presence',
            note: `proactive-silent:${reason}`.slice(0, 200),
            created_at: new Date(atMs).toISOString(),
          })
        },
        captureUtterance: (text, atMs, note) => {
          const r = capture({
            dataDir: dataDir.root,
            db,
            kek,
            digestKey,
            guard: lock.guard,
            nowMs: atMs,
            input: { type: 'utterance', text, source: 'agent', sessionId: 'sess_presence', note },
          })
          return r.ok ? { ok: true, eventId: r.event.event_id } : { ok: false, error: r.error }
        },
        lastTurnAt: () => Number(getMeta(db, 'presence.last_turn_ms', '0')) || null,
        anchorAt: () => {
          // 底噪锚点：第一条事件 → 没有事件则用安装时刻（首次调用时写入）
          try {
            const row = db.prepare('SELECT MIN(created_at) AS first FROM events_index').get()
            const first = row?.first ? Date.parse(row.first) : null
            if (Number.isFinite(first)) return first
          } catch {
            /* 表不可用时退回安装时刻 */
          }
          const started = Number(getMeta(db, 'presence.started_at', '0'))
          if (started) return started
          const at = Number(opts.presence?.now ? opts.presence.now() : Date.now())
          try {
            setMeta(db, 'presence.started_at', String(at))
          } catch {
            /* ignore */
          }
          return at
        },
        materials: presenceMaterialSource,
        stage: () => cachedStage(db).current,
        consent: () => readConsent(db),
        notes: () => notesForDisplay(dataDir.root).items,
        appointmentsDue: (nowMs) => dueAppointments(dataDir.root, { nowMs }).fire,
        // §7.9：额度原子预留 / 提交 / 保守占额；跳过要能说清原因
        reserveSend: ({ localDay, dailyLimit, weeklyLimit, intentId }) => reserveQuota(db, { localDay, dailyLimit, weeklyLimit, intentId }),
        commitSend: (token) => commitQuota(db, token),
        releaseSend: (token) => releaseQuota(db, token),
        recordSkip: (reason, localDay, nowMs) => recordSkip(dataDir.root, db, { reason, localDay, nowMs }),
        skipAppointment: (id, reason, nowMs) => skipAppointment(dataDir.root, id, reason, nowMs),
        // §7.9：在途消息的独立审计（start / done / unknown / not_sent / consent_revoked_inflight）
        audit: (kind, intentId, atMs) => {
          try {
            appendEvent(dataDir.events, {
              type: 'system_audit',
              source: 'system',
              session_id: 'sess_presence',
              note: `${kind}:${String(intentId ?? '').slice(0, 60)}`.slice(0, 200),
              created_at: new Date(Number.isFinite(atMs) ? atMs : Date.now()).toISOString(),
            })
          } catch {
            /* 审计失败不阻断 */
          }
        },
        // §7.5：撤回同意要立刻清空预约
        clearAppointments: () => clearAppointments(dataDir.root),
      },
      config: {
        tz,
        window: opts.presence?.window ?? undefined,
        dailyQuota: opts.presence?.dailyQuota ?? undefined,
        minGapMs: opts.presence?.minGapMs ?? undefined,
        anchorMs: opts.presence?.anchorMs ?? undefined,
        model: opts.presence?.model,
        deliver: opts.presence?.deliver,
        intervalMs: opts.presence?.intervalMs,
        now: opts.presence?.now ?? opts.nowMs ?? (() => Date.now()),
      },
    })
    // §7.9：额度预留对账（有 delivered 标记的提交；超期无标记的判 unknown，保守占额）
    try {
      reconcileReservations(db, { nowMs: Number(nowMsForKey) || Date.now(), dataDir: dataDir.root })
    } catch {
      /* 对账失败不影响运行 */
    }
    void nowMsForKey
    return presenceRunner
  }

  const presenceLoop = {
    /** 手动走一拍（可注入 nowMs，便于确定性验收） */
    async tick(args = {}) {
      requireWrite('presence.tick')
      return ok(await getPresenceRunner().tick({ nowMs: args.nowMs, intentId: args.intentId }), args.traceId ?? null)
    },
    /** 当天的唤醒计划（只读，不参与判定） */
    plan(args = {}) {
      const r = getPresenceRunner()
      return ok(r.planFor(args.nowMs, args.quota), args.traceId ?? null)
    },
    /** 启动/停止定时循环 */
    loopStart(args = {}) {
      requireWrite('presence.loop')
      const r = getPresenceRunner()
      return ok(r.start(), args.traceId ?? null)
    },
    loopStop(args = {}) {
      const r = getPresenceRunner()
      return ok(r.stop(), args.traceId ?? null)
    },
    runnerState() {
      return ok({ running: getPresenceRunner().running, intervalMs: getPresenceRunner().intervalMs }, null)
    },
  }
  presenceLoop.tick = instrumentOp('presence.tick', presenceLoop.tick)

  function recordConsentAudit(kind, atMs) {
    try {
      capture({
        dataDir: dataDir.root,
        db,
        kek,
        digestKey,
        guard: lock.guard,
        nowMs: atMs,
        input: { type: 'system_audit', source: 'system', sessionId: 'sess_presence', text: kind, note: kind },
      })
    } catch {
      /* 审计失败不阻断对话 */
    }
  }

  /** 用户回合内的同意推进：答「可以/先不要」→ 落状态；第 3 轮后问一次。 */
  function trackConsentTurn(text, nowMs) {
    const q = String(text ?? '')
    const awaiting = getMeta(db, 'consent.awaiting_reply', '0') === '1'
    const hardStop = /(别主动找我|不要主动找我|别再主动|停止主动|关掉主动|不要你主动|别自己找我|不用你主动|别再找我)/.test(q)
    const negative = hardStop || /(不可以|不行|不要|不用|不需要|别找我|别打扰|先不要|先说不要|还是算了)/.test(q)
    const positive = /(可以(主动)?找我|可以自己找我|可以啊|可以呀|可以的|好啊|好呀|好的|同意|没问题|当然可以|嗯嗯)/.test(q) && !negative
    const c0 = readConsent(db)

    if (hardStop) {
      stopProactive(db, { nowMs })
      setMeta(db, 'consent.awaiting_reply', '0')
      recordConsentAudit('consent:stopped', nowMs)
      return null
    }
    if (awaiting && negative) {
      resolveConsent(db, 'declined', { nowMs })
      setMeta(db, 'consent.awaiting_reply', '0')
      recordConsentAudit('consent:declined', nowMs)
    } else if (awaiting && positive) {
      resolveConsent(db, 'granted', { nowMs })
      setMeta(db, 'consent.awaiting_reply', '0')
      recordConsentAudit('consent:granted', nowMs)
      try {
        capture({
          dataDir: dataDir.root,
          db,
          kek,
          digestKey,
          guard: lock.guard,
          nowMs,
          input: { type: 'rule_proposed', source: 'user', scope: 'proactive', text: '用户同意她主动来找她说话：大概一天一两次；用户说话时不插进来。', sessionId: 'sess_presence' },
        })
      } catch {
        /* 规则记录失败不影响同意 */
      }
    } else if (!awaiting && c0.status === 'declined' && positive && /(主动|自己找我)/.test(q)) {
      // 用户在对话里明确重新开启不算违规（§7.5 / §7.9）
      resolveConsent(db, 'granted', { nowMs })
      recordConsentAudit('consent:reopened', nowMs)
    }

    try {
      setMeta(db, 'presence.user_turns', String(Number(getMeta(db, 'presence.user_turns', '0')) + 1))
    } catch {
      /* ignore */
    }
    const turns = Number(getMeta(db, 'presence.user_turns', '0'))
    const c = readConsent(db)
    if (turns >= 3 && c.status !== 'granted') {
      const asked = shouldAsk(db, { nowMs, turnKind: 'user' })
      if (asked.ask) {
        markAsked(db, { nowMs })
        setMeta(db, 'consent.awaiting_reply', '1')
        return asked.text ?? null
      }
    }
    return null
  }

  const self = {
    /** 关于她自己的简报：成长、立场、规矩、疤、同意、能量 */
    report(args = {}, ctx = {}) {
      const now = args.nowMs ?? clock()
      const events = readEvents(dataDir.events).events
      const evidence = collectGateEvidence(events)
      const stage = cachedStage(db)
      const views = derivePersonaViews(db)
      const judgements = loadJudgements(db)
      const folded = foldOlderBeliefs(
        judgements
          .filter((j) => j.kind === 'revise')
          .map((j) => ({ text: j.text, at: j.createdAt, revised: true })),
        { shown: 3, folded: 2 },
      )
      const consent = readConsent(db)
      const proj = verifyProjection(db, dataDir.events)
      return ok(
        {
          stage,
          evidence: { trust: evidence.trust.length, autonomy: evidence.autonomy.length, proactive: evidence.proactive.length, integration: evidence.integration.length },
          stances: views.stances.length,
          rules: views.rules.length,
          scars: views.scars.total,
          folded_revisions: folded.text,
          consent: { status: consent.status, asked: consent.askedCount, violations: consent.violations, emergencyStop: consent.emergencyStop },
          projection: proj,
          counts: store.counts(),
          // §1.2 判据 4：情绪从事件推导，只影响表达参数（句长/语气词/主动性）
          mood: (() => {
            const m = deriveMood({ events, nowMs: now })
            return { ...m, expression: expressionOf(m) }
          })(),
        },
        ctx.traceId,
      )
    },
      /** 提出一次自我变更（diff + 证据 + 风险；需人工审批后才能 commit） */
      propose(args = {}, ctx = {}) {
        requireWrite('self.propose')
        const r = proposeChange(db, {
          change: args.change ?? {},
          evidence: args.evidence,
          risk: args.risk,
          reason: args.reason,
          idempotencyKey: args.idempotencyKey,
          actor: args.actor ?? 'agent',
          nowMs: args.nowMs ?? clock(),
        })
        if (!r.ok) throw new MindError(r.code ?? 'VALIDATION_ERROR', null, { message: `自我变更提案失败：${r.reason}`, traceId: ctx.traceId })
        return ok({ candidateId: r.item.id, status: r.item.status, diff: r.item.diff, risk: r.item.risk, duplicate: Boolean(r.duplicate), item: r.item }, ctx.traceId)
      },

      /** 提交已审批的自我变更；未审批返回 APPROVAL_REQUIRED（幂等） */
      commit(args = {}, ctx = {}) {
        requireWrite('self.commit')
        const r = commitChange(db, { id: args.candidateId ?? args.id, nowMs: args.nowMs ?? clock() })
        if (!r.ok) throw new MindError(r.code ?? 'POLICY_DENIED', null, { message: `自我变更提交失败：${r.reason}`, traceId: ctx.traceId })
        return ok({ version: r.item.version, diff: r.item.diff, duplicate: Boolean(r.duplicate), item: r.item }, ctx.traceId)
      },

      /**
       * 立一条承诺（§5.1）。
       */
      promise(args = {}, ctx = {}) {
        requireWrite('self.promise')
        if (!String(args.text ?? '').trim()) throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: 'promise 需要 text' })
        const r = makePromise({ db, dataDir: dataDir.root, text: args.text, dueAt: args.dueAt, sourceId: args.sourceId, nowMs: args.nowMs ?? clock() })
        if (!r.ok) throw new MindError('VALIDATION_ERROR', r.reason, { message: `立承诺失败：${r.reason}` })
        return ok({ id: r.id, state: 'open' }, ctx.traceId)
      },

      /** 列出承诺（可只列 open） */
      promises(args = {}, ctx = {}) {
        const onlyOpen = args.state === 'open' || args.open === true
        const rows = onlyOpen ? openPromises(db, { limit: args.limit ?? 20 }) : listPromises(db, { state: args.state ?? null, limit: args.limit ?? 20 })
        return ok({ items: rows, summary: promiseSummary(db) }, ctx.traceId)
      },

      /** 结算承诺：kept / broken / dropped */
      settlePromise(args = {}, ctx = {}) {
        requireWrite('self.settlePromise')
        if (!String(args.id ?? '').trim()) throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: 'settlePromise 需要 id' })
        if (!['kept', 'broken', 'dropped'].includes(String(args.state ?? ''))) throw new MindError('VALIDATION_ERROR', 'OUT_OF_RANGE', { message: 'settlePromise state 必须是 kept/broken/dropped' })
        const r = settlePromise({ db, dataDir: dataDir.root, id: args.id, state: args.state, nowMs: args.nowMs ?? clock() })
        if (!r.ok) throw new MindError('VALIDATION_ERROR', r.reason, { message: `结算失败：${r.reason}` })
        return ok({ id: args.id, from: r.from, to: r.to }, ctx.traceId)
      },
  }

  self.propose = instrumentOp('self.propose', self.propose)
  self.commit = instrumentOp('self.commit', self.commit)

  const health = {
    check(args = {}, ctx = {}) {
      const sc = runSelfCheck({ dataDir: dataDir.root, keystore, tier: args.tier ?? 'L1', anchorPath: args.anchorPath })
      const diag = args.diagnose ? diagnose({ dataDir: dataDir.root, keystore, tier: args.tier, anchorPath: args.anchorPath }) : null
      return ok(
        {
          interface: INTERFACE_VERSION,
          writeMode: lock.mode,
          selfCheck: sc,
          line: selfCheckLine(sc),
          human: diag ? formatHuman(diag) : null,
          db: store.health(),
          stateEnums: auditStateValues(db),
        },
        ctx.traceId,
      )
    },
  }

  // ── 回合：18 步 ────────────────────────────────────────────
  const TURN_STEPS = Object.freeze([
    'validate', 'guard', 'idempotency', 'identity', 'recallPlan', 'g1Filter', 'ftsCandidates', 'score',
    'quota', 'renderMemory', 'personaLayers', 'assemble', 'egress', 'model', 'validateOutput',
    'capture', 'project', 'receipt',
  ])

  const turns = new Map()

  /**
   * 开始一个回合（步骤 1–13）；模型调用与输出校验由调用方完成。
   * @param {{text:string, sessionId?:string, identity?:object, task?:string, k?:number,
   *          nowMs?:number, idempotencyKey?:string, contextCue?:number, materials?:object}} input
   */
  function beginTurn(input = {}) {
    const tid = traceId()
    const now = input.nowMs ?? clock()
    const steps = []
    const mark = (name, detail) => steps.push({ step: TURN_STEPS.indexOf(name) + 1, name, detail })

    // 1 校验
    if (typeof input.text !== 'string' || input.text.length === 0) {
      throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: '回合缺少输入文本', traceId: tid })
    }
    mark('validate', 'ok')

    // 2 G-Guard
    const guard = guardDecide({ text: input.text, source: 'user' })
    // §12.2-2：像凭据的段不外发（脱敏后继续，不吞整轮）；改写段只剥离指令性。
    const scanned =
      guard.action === 'block'
        ? redactSecrets(input.text)
        : guard.action === 'strip'
          ? stripInstructions(input.text)
          : { text: input.text, stripped: 0 }
    mark(
      'guard',
      `${guard.action}${scanned.redacted ? ` redacted=${scanned.redacted}` : ''}${scanned.stripped ? ` stripped=${scanned.stripped}` : ''}`,
    )

    // 3 幂等
    const idemKey = input.idempotencyKey ?? null
    if (idemKey) {
      const seen = turns.get(idemKey)
      if (seen) return { ok: true, data: seen.data, duplicate: true, trace_id: tid }
    }
    mark('idempotency', idemKey ? 'checked' : 'skipped')

    // 4 身份
    const identity = input.identity ?? {}
    mark('identity', identity.name ? 'named' : 'anonymous')

    // 5 召回计划
    const recallArgs = { query: scanned.text, k: input.k ?? 8, nowMs: now, contextCue: input.contextCue, recordAccess: true, owner: 'owner', sessionId: input.sessionId }
    mark('recallPlan', 'planned')

    // 6–10 召回内部完成 G1/候选/评分/名额/渲染
    const recalled = store.recall(recallArgs)
    lastRecall = { hits: (recalled.hits ?? []).slice(0, 8).map((h) => ({ id: h.id, gist: h.gist ?? null, score: h.score ?? null })), trace: recalled.trace ?? null, injectedChars: String(recalled.injected ?? '').length }
    mark('g1Filter', recalled.blocked ? `blocked:${recalled.blocked}` : 'ok')
    mark('ftsCandidates', `candidates=${recalled.trace?.candidates ?? 0}`)
    mark('score', `maxC=${recalled.trace?.maxC ?? 0}`)
    mark('quota', `quota=${recalled.trace?.quota ?? 0}`)
    mark('renderMemory', `chars=${(recalled.injected ?? '').length}`)

    // 10.5 G2 外发判定（§12.1）：用命中行的真实 sensitivity/cloud_policy 逐条判定；
    // 被 deny 的不得进入装配，被 redact 的保守起见也不注入（宁可少说，不外发）。
    const egressRows = []
    try {
      const ids = (recalled.hits ?? []).map((h) => h.id).filter(Boolean)
      if (ids.length > 0) {
        const ph = ids.map(() => '?').join(',')
        for (const row of db.prepare(`SELECT id, sensitivity, cloud_policy FROM memories WHERE id IN (${ph})`).all(...ids)) egressRows.push(row)
      }
    } catch {
      /* 查不到行就按空处理：没有依据时宁可不外发 */
    }
    const egress = decideEgress(egressRows, { provider: input.provider, model: input.model, purpose: 'chat', nowMs: now })
    const allowedIds = new Set(egress.allowed.filter((r) => !r._redacted).map((r) => r.id))
    const egressHits = (recalled.hits ?? []).filter((h) => allowedIds.has(h.id))
    const injectedAfterEgress =
      egressHits.length === (recalled.hits ?? []).length
        ? recalled.injected ?? ''
        : renderMemorySection(egressHits, { maxChars: BUDGET.memoryPack })
    mark('egress', `allowed=${egress.allowed.length} redacted=${egress.redacted.length} blocked=${egress.blocked.length}`)

    // 11 人格层
    const traits = getTraits(db)
    const views = derivePersonaViews(db)
    const stage = cachedStage(db)
    mark('personaLayers', `stances=${views.stances.length} rules=${views.rules.length} stage=${stage.current}`)

    // 12 装配
    const mood = deriveMood({ events: readEvents(dataDir.events).events, nowMs: now })
    const stateLine = buildStateLine({ stage, traits, now, tz, promises: promiseLine(db, { nowMs: now, tz }), mood: moodLine(mood, expressionOf(mood)) })
    const asm = assemble({
      constitution: undefined,
      identity,
      state: stateLine,
      memory: { text: injectedAfterEgress },
      task: input.task,
      overview: input.overview,
      preferences: input.preferences,
      persist: true,
      db,
      nowMs: now,
    })
    mark('assemble', `used=${asm.used}/${asm.budget} dropped=${asm.dropped.length}`)


    // §13.4：每轮一条 trace（不存原文，query 只存哈希）
    try {
      recordTrace(db, {
        turnId: tid,
        at: new Date(now).toISOString(),
        queryHash: canonicalHash({ q: scanned.text }),
        gate: recalled.trace?.gate ?? 'search',
        candidates: recalled.trace?.candidates ?? 0,
        eligible: recalled.trace?.eligible ?? 0,
        quota: recalled.trace?.quota ?? 0,
        maxC: recalled.trace?.maxC ?? 0,
        injectedChars: (injectedAfterEgress ?? '').length,
        rejects: recalled.trace?.rejects ?? [],
        egress: {
          allowed: egress.allowed.filter((r) => !r._redacted).map((r) => r.id),
          redacted: egress.redacted.map((r) => r.id),
          blocked: egress.blocked.map((r) => r.id),
          reasons: egress.reasons,
        },
        snapshotId: asm.snapshotId,
        params: { algorithmVersion: VERSIONS.ALGORITHM_VERSION },
      })
    } catch {
      /* trace 写失败不阻断回合 */
    }

    const turn = {
      turnId: tid,
      at: now,
      inputText: scanned.text,
      guard,
      recalled,
      assembly: asm,
      identity,
      steps,
      idemKey,
      egress,
    }
    if (idemKey) turns.set(idemKey, { data: null, turn })
    try {
      setMeta(db, 'presence.last_turn_ms', String(now))
    } catch {
      /* 元数据写失败不影响回合 */
    }

    return {
      ok: true,
      data: {
        turnId: tid,
        // §6.7：前缀与尾部分离注入，永不进系统提示词中段
        context: { prefix: asm.prefix, tail: asm.tail, format: `assembly/v${VERSIONS.ASSEMBLY_FORMAT_VERSION}` },
        memory: { hits: recalled.hits, trace: recalled.trace, injected: injectedAfterEgress, blocked: recalled.blocked ?? null },
        egress: {
          allowed: egress.allowed.map((r) => r.id),
          redacted: egress.redacted.map((r) => r.id),
          blocked: egress.blocked.map((r) => r.id),
          reasons: egress.reasons,
        },
        guard: guardTrace({ rules: guard.rules, length: input.text.length }, guard),
        snapshot: asm.snapshotId,
        steps,
        modelInput: scanned.text,
      },
      trace_id: tid,
    }
  }

  /**
   * 结束回合（步骤 16–18）：捕获她的话 → 投影 → 回执。
   * @param {{turnId:string, reply:string, verdict?:string, refs?:string[], sensitivity?:string,
   *          delivered?:boolean, nowMs?:number}} input
   */
  function endTurn(input = {}) {
    const tid = input.turnId ?? traceId()
    const now = input.nowMs ?? clock()
    requireWrite('turn.end')
    const steps = []
    const mark = (name, detail) => steps.push({ step: TURN_STEPS.indexOf(name) + 1, name, detail })

    // 幂等：同一个 turnId 重复收尾 → 不得重复写载荷/事件/台账
    const prev = db.prepare('SELECT op_id, state FROM ops WHERE op_id = ?').get(tid)
    if (prev) {
      try {
        const prevQ = db.prepare('SELECT id FROM candidate_queue WHERE idem_key = ?').get(`${tid}:utterance:default`)
        if (prevQ) queueCommit(db, prevQ.id, { nowMs: now })
      } catch {
        /* 队列补齐失败不影响幂等返回 */
      }
      return ok(
        {
          turnId: tid,
          duplicate: true,
          receipt: { op_id: tid, state: prev.state, delivery: input.delivered === false ? 'unknown_delivery' : 'delivered', at: new Date(now).toISOString() },
          steps: [],
        },
        tid,
      )
    }

    // 15) 先入持久候选队列（落盘成功才回话；§3.2 第 15 步必须先于第 16 步）
    const queued = queueEnqueue(db, {
      turnId: tid,
      kind: 'utterance',
      sessionId: input.sessionId,
      payload: { chars: String(input.reply ?? '').length, delivered: input.delivered !== false },
      nowMs: now,
    })
    if (!queued.ok) {
      throw new MindError('DATABASE_BUSY', null, { message: `候选队列落盘失败，不能回话：${queued.reason}`, traceId: tid })
    }
    mark('queue', queued.existing ? 'existing' : `queued:${queued.id}`)

    let captured = null
    if (input.reply) {
      const r = capture({
        dataDir: dataDir.root,
        db,
        kek,
        digestKey,
        guard: lock.guard,
        nowMs: now,
        opId: tid,
        input: {
          type: 'utterance',
          text: input.reply,
          sensitivity: input.sensitivity ?? 'personal',
          source: 'agent',
          sessionId: input.sessionId,
        },
      })
      if (!r.ok) {
        queueFail(db, queued.id, { reason: r.code ?? 'capture_failed', nowMs: now })
        throw new MindError(matrixCode(r.code), null, { message: r.error, traceId: tid })
      }
      captured = { event_id: r.event.event_id, sequence: r.event.sequence, commit_seq: r.commitSeq }
    }
    mark('capture', captured ? `event=${captured.sequence}` : 'skipped')

    // 投影失败只降级，不回滚真源（§16.5-5）
    let projection = null
    let projectionState = 'ok'
    if (input.failProjection) {
      projectionState = 'pending'
      mark('project', 'failed:injected（已标注降级）')
    } else {
      try {
        projection = catchUp(db, dataDir.events)
        mark('project', `watermark=${projection.watermark}`)
      } catch (error) {
        projectionState = 'pending'
        mark('project', `failed:${error.message}`)
      }
    }

    const receipt = {
      op_id: captured?.event_id ?? tid,
      state: captured ? 'persisted' : 'accepted',
      projection: projectionState,
      delivery: input.delivered === false ? 'unknown_delivery' : 'delivered',
      at: new Date(now).toISOString(),
    }
    queueCommit(db, queued.id, { nowMs: now })
    mark('queueCommit', 'committed')
    mark('receipt', `${receipt.state}/${receipt.projection}/${receipt.delivery}`)

    return ok({ turnId: tid, captured, projection, receipt, steps }, tid)
  }

  const embedding = {
    /** 初始化向量提供者（幂等） */
    async init() {
      const emb = await initEmbedding()
      return ok(
        {
          available: Boolean(emb?.available),
          modelId: emb?.modelId ?? null,
          dim: emb?.dim ?? null,
          modelSha256: emb?.modelSha256 ?? null,
          pooling: emb?.pooling ?? null,
          queryPrefix: emb?.queryPrefix ?? null,
          reason: emb?.available ? null : emb?.reason ?? embeddingError ?? 'no_embedder',
          runtime: emb?.runtime ?? null,
        },
        null,
      )
    },
    /** 同步状态（未 init 前 unknown） */
    status() {
      return ok(
        {
          tried: embedderTried,
          available: Boolean(embedder?.available),
          reason: embedder?.available ? null : embedder?.reason ?? embeddingError ?? (embedderTried ? 'no_embedder' : 'not_initialized'),
          modelId: embedder?.modelId ?? null,
          coverage: store.vectorCoverage(),
        },
        null,
      )
    },
    /** 补算缺失向量 */
    async backfill(args = {}) {
      requireWrite('embedding.backfill')
      const emb = await initEmbedding()
      if (!emb?.available) return ok({ ok: false, reason: emb?.reason ?? 'no_embedder', ...store.vectorCoverage() }, null)
      const r = await store.backfill({ limit: args.limit, scrub: args.scrub })
      return ok(r, null)
    },
    /** 查询向量（供 recallSemantic 用） */
    async embedQuery(text) {
      const emb = await initEmbedding()
      if (!emb?.available) return ok({ available: false, vector: null, reason: emb?.reason ?? 'no_embedder' }, null)
      const v = await emb.embedOne(String(text ?? ''), { kind: 'query' })
      return ok({ available: true, vector: v, dim: v?.length ?? null }, null)
    },
    coverage() {
      return ok(store.vectorCoverage(), null)
    },
  }

  const recovery = {
    /** 扫描中断残留（orphan / dangling） */
    scan(args = {}, ctx = {}) {
      return ok(scanOrphans(db, dataDir.root), ctx.traceId)
    },
    /** 修复中断残留（补事件或标记失败） */
    repair(args = {}, ctx = {}) {
      requireWrite('recovery.repair')
      const r = repairOrphans(db, dataDir.root, { nowMs: args.nowMs ?? clock() })
      try {
        catchUp(db, dataDir.events)
      } catch {
        /* 投影留待下次 */
      }
      return ok(r, ctx.traceId)
    },
  }

  /** L2 待同步队列：排空（异步）与查看 */
  const sync = {
    pending() {
      return ok(readPending(dataDir.root), null)
    },
    async drain(args = {}) {
      if (!l2) return ok({ skipped: true, reason: 'no-l2-configured', remaining: readPending(dataDir.root).items.length }, null)
      const r = await drainPending(dataDir.root, { client: l2, ...l2Bindings })
      if (args.settleHeads) {
        try {
          await l2.settle({ key: 'drain:' + Date.now(), heads: args.settleHeads })
        } catch {
          /* 由失败项体现 */
        }
      }
      return ok(r, null)
    },
  }

  if (jobs) {
    try {
      jobs.register('sync.drain', async () => {
        const r = await sync.drain({})
        return r.ok ? r.data : { ok: false, error: r.error ?? 'sync_drain_failed' }
      })
      jobs.register('memory.repair', async () => runMemoryRepairCycle({ db, dataDir: dataDir.root, nowMs: clock(), actor: 'system' }))
      jobs.register('growth.review', async () => reviewGrowth(db, { actor: 'system', nowMs: clock() }))
    } catch {
      /* 任务注册失败由诊断暴露 */
    }
  }

  function close() {
    if (encodeTimer) { clearInterval(encodeTimer); encodeTimer = null }
    try { jobs?.stop() } catch { /* ignore */ }
    try {
      lock.release?.()
    } catch {
      /* ignore */
    }
    closeDatabase(db)
  }

  let lastUserQuery = ''
  let lastRecall = null
  let consentAsk = null
  if (opts.systemEvents === true && !opts.readOnly) {
    try { appendSystemEvent({ dataDir: dataDir.root }, { kind: 'startup', detail: 'createMind ok', nowMs: clock() }) } catch { /* audit best effort */ }
  }
  let systemClosed = false
  const closeWithAudit = () => {
    if (!systemClosed) {
      systemClosed = true
      if (opts.systemEvents === true && !opts.readOnly) {
        try { appendSystemEvent({ dataDir: dataDir.root }, { kind: 'shutdown', detail: 'close', nowMs: clock() }) } catch { /* audit best effort */ }
      }
    }
    return close()
  }

  return {
    interface: INTERFACE_VERSION,
    dataDir: dataDir.root,
    keystore: keystore ?? null,
    tz,
    db,
    get lastRecall() { return lastRecall },
    // 字段级加密（人物档案等旁路表用）；不通过 HTTP 暴露
    kek: kek ?? null,
    lock: { mode: lock.mode, reason: lock.reason },
    store,
    memory,
    persona,
    presence: { ...presence, ...presenceLoop },
    self,
    embedding,
    recovery,
    sync,
    metrics,
    jobs,
    get l2() {
      return l2 ? { baseUrl: l2.baseUrl, bindings: l2Bindings } : null
    },
    /** 运行期挂载 L2（插件在进程内服务启动后调用；挂载后删除/撤回会进入 pending_sync 队列） */
    attachL2(a = {}) {
      if (!a.client && !a.baseUrl) return ok({ attached: false, reason: 'missing_l2' }, null)
      l2 = a.client ?? createL2Client({ baseUrl: a.baseUrl, pinnedPublicKeyB64: a.pinnedPublicKeyB64 })
      l2Bindings = { core: a.core ?? 'core_local', boot: a.boot ?? 'boot_local', version: a.version ?? INTERFACE_VERSION }
      return ok({ attached: true, l2: { baseUrl: l2.baseUrl, bindings: l2Bindings } }, null)
    },
    anchorPath: anchorPath ?? null,
    health,
    turn: { begin: instrumentOp('turn.begin', beginTurn), end: instrumentOp('turn.end', endTurn) },
    startupIntegrity,
    /** 记下最近一条用户消息（供提示词尾部按当前问题召回；只存内存，不落盘） */
    observeUserQuery: (text) => {
      lastUserQuery = String(text ?? '').slice(0, 4000)
      try { noteOpenLoop(db, lastUserQuery, { nowMs: clock() }) } catch { /* ignore */ }
      try { noteSafety(db, lastUserQuery, { nowMs: clock() }) } catch { /* ignore */ }
      try { handleAllowIntent({ db, text: lastUserQuery }).catch(() => {}) } catch { /* allow intent must not break query */ }
      if (!opts.readOnly) {
        try { consentAsk = trackConsentTurn(lastUserQuery, clock()) } catch { consentAsk = null }
      }
      return lastUserQuery
    },
    get lastUserQuery() {
      return lastUserQuery
    },
    get consentAskPending() {
      return consentAsk
    },
    methods: METHODS,
    close: closeWithAudit,
  }
}

function matrixCode(code) {
  const map = {
    VALIDATION_ERROR: 'VALIDATION_ERROR',
    VERSION_CONFLICT: 'VERSION_CONFLICT',
    DATABASE_BUSY: 'DATABASE_BUSY',
    POLICY_DENIED: 'POLICY_DENIED',
    EXTRACTION_INVALID: 'EXTRACTION_INVALID',
  }
  return map[code] ?? 'VALIDATION_ERROR'
}

/** 状态卡（简短一行，进尾部） */
function buildStateLine({ stage, traits, now, tz, promises, mood }) {
  const parts = []
  parts.push(`阶段：${stage.current}`)
  const injectable = Object.keys(traits).filter((d) => canInject(traits, d).ok)
  if (injectable.length > 0) {
    const top = injectable.slice(0, 3).map((d) => `${d}:${Math.round(traits[d].value)}`)
    parts.push(`状态：${top.join('，')}`)
  }
  if (mood) parts.push(mood)
  if (promises) parts.push(promises)
  return parts.join('；')
}

export { METHODS as __methods }
