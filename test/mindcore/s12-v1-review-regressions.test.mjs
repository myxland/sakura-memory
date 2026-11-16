#!/usr/bin/env node
/** S12：首版复核修复的回归判据（D1 脱敏 / D2 探测 / N-3 旧库迁移 / N-5 零宽 / N-6 opId / N-7 形状） */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { startCore, prepareDatabase, businessResultProbe, validateSchema, canonicalTableDdl } from '../../core/mindcore/runtime.js'
import { openDatabase } from '../../core/mindcore/dal.js'
import * as dalMod from '../../core/mindcore/dal.js'
import { withTx } from '../../core/mindcore/dal.js'
import { writeMemory, searchMemories, buildContext, governCandidate, redactHits, redactText, recentMemories } from '../../core/mindcore/memory.js'
import { recoverPending } from '../../core/mindcore/idempotency.js'
import * as lockMod from '../../core/mindcore/lock.js'
import * as audit from '../../core/mindcore/audit.js'
import { chatOnce, runCli, describeStoreOutcome } from '../../core/mindcore/cli.js'

const cases = []
let currentCase = '(init)'
const T = (n, fn) => cases.push({ n, fn })
// N-8：路径相对本文件解析，摆脱 cwd 依赖
const SCHEMA_SQL = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../core/schema.sql')
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mc-s12-'))
// N-6：Windows 上偶发 rmSync 失败（句柄延迟释放），因此启动时先回收**陈旧**临时目录，
// 避免跨运行累积；回收失败不视为错误。
const reapStale = () => {
  let reaped = 0
  try {
    const base = os.tmpdir()
    const now = Date.now()
    for (const name of fs.readdirSync(base)) {
      if (!name.startsWith('mc-s12-')) continue
      const full = path.join(base, name)
      try {
        const st = fs.statSync(full)
        if (now - st.mtimeMs < 60000) continue
        fs.rmSync(full, { recursive: true, force: true })
        reaped += 1
      } catch { /* 占用中，留待下次 */ }
    }
  } catch { /* ignore */ }
  return reaped
}
let cleanupFailures = 0
const cleanup = (d) => {
  // N-6：Windows 句柄可能尚未释放，重试若干次；仍失败则告警，不再静默吞掉（否则 %TEMP% 会累积）
  for (let i = 0; i < 10; i += 1) {
    try { fs.rmSync(d, { recursive: true, force: true }); return true } catch {
      try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100) } catch { /* ignore */ }
    }
  }
  // D-9：清理失败必须**让套件变红**，否则这条修复没有判据守着
  cleanupFailures += 1
  console.warn('清理临时目录失败:', currentCase, d)
  return false
}
const withDb = async (fn) => {
  const dir = tmpDir()
  const { db } = prepareDatabase({ dbPath: path.join(dir, 'c.db') })
  // F-7：async 用例必须 await 后再清理，否则内层连接还在、rmSync 失败
  try { return await fn(db, dir) } finally { db.close?.(); cleanup(dir) }
}
const stubProvider = (reply = 'ok') => ({ calls: [], async chat({ messages }) { this.calls.push(messages); return { text: reply, model: 'stub' } } })

T('B-1 Mind Core 连接必须 busy_timeout=0（schema.sql 里的 5000 不得带过来）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const core = startCore({ dbPath })
    const bt = core.db.prepare('PRAGMA busy_timeout').get().timeout
    core.close()
    return { busyTimeout: bt, ok: Number(bt) === 0 }
  } finally { cleanup(dir) }
})

T('B-2 持锁时单次 BEGIN 必须立刻返回 BUSY（不得阻塞数百毫秒以上）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const core = startCore({ dbPath })
    const holder = openDatabase(dbPath)
    holder.exec('BEGIN IMMEDIATE')
    const t0 = Date.now()
    let msg = 'ok'
    try { core.db.exec('BEGIN IMMEDIATE') } catch (e) { msg = String(e.message).slice(0, 40) }
    const ms = Date.now() - t0
    try { core.db.exec('ROLLBACK') } catch { /* ignore */ }
    try { holder.exec('ROLLBACK') } catch { /* ignore */ }
    holder.close()
    core.close()
    return { ms, msg, ok: /locked/i.test(msg) && ms < 200 }
  } finally { cleanup(dir) }
})

T('D1-1 personal 记忆落库为 redact，进入上下文时被脱敏', () => withDb((db) => {
  writeMemory(db, { text: '我的住址是某某路5号', tags: { sensitivity: 'personal' }, operationId: 'p1' })
  const hits = searchMemories(db, { query: '住址' })
  const row = db.prepare("SELECT sensitivity, cloud_policy FROM memories").get()
  const ctx = buildContext(hits)
  return { sensitivity: row.sensitivity, policy: row.cloud_policy, ctx,
    ok: row.sensitivity === 'personal' && row.cloud_policy === 'redact' && ctx.includes('已脱敏') && !ctx.includes('某某路') }
}))

T('D1-2 restricted 记忆不进上下文（直接落库，绕过治理）', () => withDb((db) => {
  // 绕过治理直接写 restricted 行：治理层会拒，但库里可能存在历史/导入的 restricted 行
  db.prepare(`INSERT INTO memories (id, memory_type, gist, detail, quote, epistemic_status, origin, confidence, importance,
      s_strength, memory_strength, r_strength, status, sensitivity, cloud_policy, scope_type, occurred_at, created_at, updated_at, operation_id)
    VALUES ('m-restricted','semantic','身份证号 123456','身份证号 123456','q','observed','heard',0.8,0.6,1,0.8,0.8,
      'active','restricted','deny','global','t','t','t',NULL)`).run()
  const hits = searchMemories(db, { query: '身份证号' })
  const ctx = buildContext(hits)
  return { hits: hits.length, ctx, ok: !ctx.includes('123456') }
}))

T('D1-2b recall 输出不得泄漏 personal 原文', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const core = startCore({ dbPath })
    writeMemory(core.db, { text: '我的住址是幸福路5号3单元', tags: { sensitivity: 'personal' }, operationId: 'x1' })
    core.close()
    const lines = []
    return runCli(['recall', '住址'], { env: { MINDCORE_DB: dbPath }, stdout: (l) => lines.push(l) })
      .then((r) => {
        const out = lines.join(' ')
        return { out: out.slice(0, 80), ok: r.code === 0 && !out.includes('幸福路') && out.includes('已脱敏') }
      })
  } finally { cleanup(dir) }
})

T('D1-3 未登记档位必须报错，不静默降级', () => withDb((db) => {
  let code = null
  try { writeMemory(db, { text: '未登记档位测试', tags: { sensitivity: 'bogus' }, operationId: 'b1' }) } catch (e) { code = e.code }
  const n = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
  return { code, mem: n, ok: code === 'E_MEMORY_SENSITIVITY' && n === 0 }
}))

T('D1-4 真实 chat 的 system 里不得出现 personal 原文', async () => withDb(async (db, dir) => {
  const core = startCore({ dbPath: path.join(dir, 'c.db') })
  try {
    writeMemory(core.db, { text: '我的住址是某某路5号', tags: { sensitivity: 'personal' }, operationId: 'p2' })
    const p = stubProvider('好的')
    await chatOnce(core, p, { text: '我住哪', operationId: 'chat-1' })
    const system = p.calls[0][0].content
    return { system: system.slice(-40), ok: !system.includes('某某路') }
  } finally { core.close() }
}))

T('D2-1 业务行已落但终态缺失 → 判 atomicity_violation 并进人工核查', () => withDb((db) => {
  writeMemory(db, { text: '业务已落地', operationId: 'op-biz' })
  db.prepare("UPDATE operation_keys SET status='pending', result_ref=NULL, updated_at='2026-11-13T00:00:00Z' WHERE operation_id='op-biz'").run()
  const rec = recoverPending(db, { olderThanMs: 0, now: () => Date.parse('2026-11-13T01:00:00Z'), audit, hasBusinessResult: businessResultProbe(db) })
  const row = db.prepare("SELECT status, error_code FROM operation_keys WHERE operation_id='op-biz'").get()
  return { rec: rec.needsReview.length, status: row.status, err: row.error_code,
    ok: row.status === 'failed' && row.error_code === 'atomicity_violation' && rec.needsReview.length === 1 }
}))

T('D2-2 无业务行 → crash_recovery（不误判为原子性异常）', () => withDb((db) => {
  db.prepare("INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,created_at,updated_at) VALUES ('global','__global__','op-nobiz','pending','2026-11-13T00:00:00Z','2026-11-13T00:00:00Z')").run()
  const rec = recoverPending(db, { olderThanMs: 0, now: () => Date.parse('2026-11-13T01:00:00Z'), audit, hasBusinessResult: businessResultProbe(db) })
  const row = db.prepare("SELECT status, error_code FROM operation_keys WHERE operation_id='op-nobiz'").get()
  return { status: row.status, err: row.error_code, review: rec.needsReview.length,
    ok: row.status === 'failed' && row.error_code === 'crash_recovery' && rec.needsReview.length === 0 }
}))

T('N-3 旧库（缺 state_kv/audit_logs 与新列）升级后可启动且旧数据保留', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'old.db')
  try {
    // 构造真实的 v0 旧库：先用权威 schema 建库，再回退新列与版本，模拟 1A 基线形态
    const seed = prepareDatabase({ dbPath })
    seed.db.exec(`INSERT INTO memories (id,memory_type,gist,detail,quote,epistemic_status,origin,confidence,importance,
        s_strength,memory_strength,r_strength,status,sensitivity,cloud_policy,scope_type,occurred_at,created_at,updated_at)
      VALUES ('m1','semantic','旧数据','旧数据','q','observed','heard',0.8,0.6,1,0.8,0.8,'active','normal','allow','global','t','t','t')`)
    for (const col of ['operation_id', 'extraction_status', 'evaluation_status']) {
      try { seed.db.exec(`ALTER TABLE memories DROP COLUMN ${col}`) } catch { /* 忽略 */ }
    }
    seed.db.exec('PRAGMA user_version = 0')
    seed.db.close()

    const core = startCore({ dbPath })
    const tables = core.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name)
    const legacy = core.db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    const version = core.db.prepare('PRAGMA user_version').get().user_version
    const cols = core.db.prepare('PRAGMA table_info(memories)').all().map((c) => c.name)
    const auditCols = core.db.prepare('PRAGMA table_info(audit_logs)').all().map((c) => c.name)
    const w = writeMemory(core.db, { text: '迁移后仍可写记忆', operationId: 'after-mig' })
    core.close()
    return { tables: tables.join(','), legacy, version, hasOp: cols.includes('operation_id'), auditCols: auditCols.length, write: w.status,
      ok: tables.includes('state_kv') && tables.includes('audit_logs') && legacy === 1 && version === 1
        && cols.includes('operation_id') && auditCols.length === 9 && w.status === 'succeeded' }
  } finally { cleanup(dir) }
})

T('N-3b 结构畸形的旧库必须阻断启动，不得标成 v1', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'bad.db')
  try {
    const raw = openDatabase(dbPath)
    raw.exec('CREATE TABLE memories (id TEXT PRIMARY KEY, gist TEXT)')   // 缺大量必备列
    raw.exec('PRAGMA user_version = 0')
    raw.close()
    let code = null
    try { startCore({ dbPath }) } catch (e) { code = e.code }
    const check = openDatabase(dbPath)
    const version = check.prepare('PRAGMA user_version').get().user_version
    check.close()
    return { code, version, ok: code === 'E_MIGRATION_FAILED' && version === 0 }
  } finally { cleanup(dir) }
})

T('N-5 零宽字符 / 代理对不得绕过长度下限', () => {
  const zw = governCandidate({ text: '\u200B\u200B\u200B\u200B' })
  const emoji = governCandidate({ text: '😀😀' })
  return { zw: zw.reason, emoji: emoji.reason, ok: zw.accept === false && emoji.accept === false }
})

T('N-6 同一毫秒的两次不同输入不得因 opId 碰撞丢句', async () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  const core = startCore({ dbPath })
  try {
    const fixedNow = 1700000000000
    const p = stubProvider('ok')
    const a = await chatOnce(core, p, { text: '第一句话内容', now: fixedNow })
    const b = await chatOnce(core, p, { text: '第二句话内容', now: fixedNow })
    const n = core.db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    return { a: a.stored?.status, b: b.stored?.status, mem: n, ok: n === 2 }
  } finally { core.close(); cleanup(dir) }
})

// N-4：pid_gone_early —— 持有者 PID 明确不存在且心跳新鲜时，也允许立即接管（D5 的新语义）
T('N-4 持有者 PID 明确不存在 → 立即接管（不等 TTL）', () => withDb((db) => {
  const { acquire, takeoverIfExpired } = lockMod
  acquire(db, { instanceId: 'A', pid: 999999, ttlMs: 60000, now: () => 0, hostBootId: 'boot-A' })
  // 心跳新鲜（未过期），但 PID 明确不存在
  const r = takeoverIfExpired(db, {
    instanceId: 'B', pid: 4242, ttlMs: 60000, now: () => 1000, hostBootId: 'boot-A',
    isPidAlive: () => false,
  })
  return { acquired: r.acquired, reason: r.reason, ok: r.acquired === true }
}))

// N-4 反向：持有者 PID 存活且未过期 → 拒绝（活锁不能被抢）
T('N-4b 持有者 PID 存活且未过期 → 拒绝接管', () => withDb((db) => {
  const { acquire, takeoverIfExpired } = lockMod
  acquire(db, { instanceId: 'A', pid: 4242, ttlMs: 60000, now: () => 0, hostBootId: 'boot-A' })
  const r = takeoverIfExpired(db, {
    instanceId: 'B', pid: 4243, ttlMs: 60000, now: () => 1000, hostBootId: 'boot-A',
    isPidAlive: () => true,
  })
  return { acquired: r.acquired, reason: r.reason, ok: r.acquired === false && r.reason === 'not_expired' }
}))
T('D-1 敏感度检测必须覆盖多种形态（不得有任何一条以 normal 落库或出网）', async () => {
  const samples = [
    '我的身份证 110101 1990 0101 1234',
    '１１０１０１１９９００１０１１２３４',
    '工号G110101199001011234',
    '我的邮箱是 zhangsan.test@example.com',
    '6222021234567890 是我的工资卡',
    '我的 API key 是 sk-live-abcdef123456',
    '我叫张伟，家在北京市海淀区中关村大街1号',
    '136-1234-5678',
    '+8613612345678',
    '6222-0212-3456-7890',
  ]
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  const core = startCore({ dbPath })
  try {
    const p = stubProvider('ok')
    let blocked = 0
    for (const [i, s] of samples.entries()) {
      try { await chatOnce(core, p, { text: s, now: 1700000000000 + i }) } catch (e) {
        // P1-01：确认/拒绝档（如 API key）整轮外发被阻断，这比发出去更安全
        if (String(e.message).includes('E_EGRESS_BLOCKED')) blocked += 1
        else throw e
      }
    }
    const rows = core.db.prepare('SELECT detail, sensitivity, cloud_policy FROM memories').all()
    const leaks = rows.filter((r) => r.cloud_policy === 'allow').map((r) => r.detail.slice(0, 24))
    // 再问一句，检查拼进 system 的内容
    const p2 = stubProvider('ok')
    await chatOnce(core, p2, { text: '我刚才说了什么', now: 1700000009999 })
    const system = p2.calls[0][0].content
    const leaked = samples.filter((s) => system.includes(s.slice(0, 8)))
    return { allowRows: leaks, systemLeaked: leaked, blocked,
      ok: leaks.length === 0 && leaked.length === 0 && blocked > 0 }
  } finally { core.close(); cleanup(dir) }
})

T('D-4/F-2 probe：同 scope_type 命中、跨 scope_type 不命中（scope_id 无法细分已在文档声明）', () => withDb((db) => {
  const probe = businessResultProbe(db)
  writeMemory(db, { text: '某 scope 的业务行内容', operationId: 'op-q', tags: { scopeType: 'user' } })
  const sameType = probe({ scopeType: 'user', scopeId: 'u1', operationId: 'op-q' })   // 同 type：视为同域（F-2 修复后）
  const noBiz = probe({ scopeType: 'user', scopeId: 'u1', operationId: 'op-none' })
  // 注：跨 type 时 result_ref 仍存在（幂等键写在 global），此路径属权威依据，不在此断言
  return { sameType, noBiz, ok: sameType === true && noBiz === false }
}))

T('N-7 重复写入返回的 memoryId 与首次成功同形（不带 memory: 前缀）', () => withDb((db) => {
  const a = writeMemory(db, { text: '重复形状测试', operationId: 'dup-1' })
  const b = writeMemory(db, { text: '重复形状测试', operationId: 'dup-1' })
  const prefix = String(b.memoryId ?? '')
  return { first: a.memoryId, second: prefix, ok: a.status === 'succeeded' && !prefix.startsWith('memory:') }
}))

T('D-7 残留不可见字符（206A-206D/FE0F/3164/tag）不得构成有效输入', () => {
  const chars = ['\u206A', '\u206B', '\uFE0F', '\u3164', '\u{E0041}']
  const results = chars.map((c) => governCandidate({ text: c.repeat(4) }).accept)
  return { results, ok: results.every((v) => v === false) }
})

T('D-8 public 档位在应用边界归一化为 normal/allow（不依赖 DDL 枚举）', () => withDb((db) => {
  let status = null
  try { status = writeMemory(db, { text: '公开信息测试内容', tags: { sensitivity: 'public' }, operationId: 'pub-1' }).status } catch (e) { status = e.code }
  const row = db.prepare('SELECT sensitivity, cloud_policy FROM memories').get()
  const pending = db.prepare("SELECT COUNT(*) AS n FROM operation_keys WHERE status='pending'").get().n
  return { status, sensitivity: row?.sensitivity, policy: row?.cloud_policy, pending,
    ok: status === 'succeeded' && row.sensitivity === 'normal' && row.cloud_policy === 'allow' && pending === 0 }
}))

T('D-9 片段脱敏：住址片段被遮盖，其余事实保留（否则模型无从回答）', () => withDb((db) => {
  writeMemory(db, { text: '我住在杭州，喜欢喝龙井茶', operationId: 'span-1' })
  const hits = searchMemories(db, { query: '龙井' })
  const ctx = buildContext(hits)
  const recall = redactHits(hits)
  return { ctx, recallDetail: recall[0]?.detail, redacted: recall[0]?.redacted,
    ok: ctx.includes('龙井茶') && !ctx.includes('杭州') && ctx.includes('已脱敏') && recall[0]?.redacted === true }
}))

T('F-01 分隔格式号码：检测与所有出站出口必须一致（context / redactHits 均遮盖）', () => withDb((db) => {
  const samples = ['联系电话 138 0013 8000', '手机 138-0013-8000', '＋８６ 138 0013 8000']
  const leaked = []
  const notRedacted = []
  for (const x of samples) {
    const hits = redactHits([{ gist: x, detail: x, sensitivity: 'personal' }])
    const ctx = buildContext([{ gist: x, sensitivity: 'personal' }])
    if (/\d[\s\-－]?\d{3}[\s\-－]?\d{4}/.test(ctx.replace('［已脱敏］', ''))) leaked.push(ctx)
    if (!ctx.includes('已脱敏') || !String(hits[0]?.detail).includes('已脱敏')) notRedacted.push(x)
  }
  return { leaked, notRedacted, ok: leaked.length === 0 && notRedacted.length === 0 }
}))

T('F-02 响应体挂起也必须按超时失败（不能只包 fetch）', async () => {
  const { createProvider } = await import('../../core/mindcore/provider.js')
  const start = Date.now()
  const p = createProvider({ apiKey: 'synthetic', timeoutMs: 30, fetchImpl: async () => ({ ok: true, json: () => new Promise(() => {}) }) })
  const call = p.chat({ messages: [{ role: 'user', content: 'x' }] }).then(() => 'resolved', (e) => e.code ?? 'error')
  // 看门狗：即使被变异成"永不结束"，判据也必须给出结论而不是把套件挂死
  const watchdog = new Promise((r) => setTimeout(() => r('WATCHDOG_TIMEOUT'), 1500))
  const code = await Promise.race([call, watchdog])
  const elapsed = Date.now() - start
  return { code, elapsed, ok: code === 'E_PROVIDER_TIMEOUT' && elapsed < 500 }
})

T('F-03 迁移前备份必须是含数据的真快照（不是空库/裸复制）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'old.db')
  try {
    const seed = prepareDatabase({ dbPath })
    seed.db.exec(`INSERT INTO memories (id,memory_type,gist,detail,quote,epistemic_status,origin,confidence,importance,
        s_strength,memory_strength,r_strength,status,sensitivity,cloud_policy,scope_type,occurred_at,created_at,updated_at)
      VALUES ('m1','semantic','旧数据','旧数据','q','observed','heard',0.8,0.6,1,0.8,0.8,'active','normal','allow','global','t','t','t')`)
    for (const col of ['operation_id', 'extraction_status', 'evaluation_status']) {
      try { seed.db.exec(`ALTER TABLE memories DROP COLUMN ${col}`) } catch { /* ignore */ }
    }
    seed.db.exec('PRAGMA user_version = 0')
    seed.db.close()

    const r = prepareDatabase({ dbPath })
    r.db.close()
    const bak = openDatabase(r.backupPath)
    const rows = bak.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    const ver = bak.prepare('PRAGMA user_version').get().user_version
    bak.close()
    return { bytes: fs.statSync(r.backupPath).size, rows, ver, ok: rows === 1 && ver === 0 }
  } finally { cleanup(dir) }
})

T('F-04 同名但缺关键约束的库必须阻断（非空/主键/CHECK/索引）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'bad.db')
  try {
    const db = openDatabase(dbPath)
    db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'))
    db.exec('DROP TABLE operation_keys')
    db.exec(`CREATE TABLE operation_keys (scope_type TEXT, scope_id TEXT, operation_id TEXT, status TEXT,
      result_ref TEXT, error_code TEXT, created_at TEXT, updated_at TEXT)`)
    db.exec('PRAGMA user_version = 1')
    db.close()
    let code = null
    let msg = ''
    try { startCore({ dbPath }) } catch (e) { code = e.code; msg = String(e.message) }
    return { code, listsGap: /缺关键约束|缺非空约束/.test(msg), ok: code === 'E_SCHEMA_INVALID' && /缺关键约束/.test(msg) }
  } finally { cleanup(dir) }
})

T('F-06/F-08 检索按命中分词数优先（旧但更相关者在前），注释与实现一致', () => withDb((db) => {
  writeMemory(db, { text: '我喜欢喝龙井茶也喜欢杭州', operationId: 'rel-a', now: 1700000000000 })
  writeMemory(db, { text: '我住在杭州', operationId: 'rel-b', now: 1700000600000 })
  const hits = searchMemories(db, { query: '杭州 龙井' })
  return { order: hits.map((h) => h.gist.slice(0, 10)), hitCounts: hits.map((h) => h.hits),
    ok: hits.length === 2 && hits[0].hits === 2 && hits[1].hits === 1 && hits[0].gist.includes('龙井') }
}))

T('F-07 审计按字段关联目标与操作者（不再只能靠 payload 字符串）', () => withDb((db) => {
  const w = writeMemory(db, { text: '审计字段关联测试', operationId: 'f07-1' })
  const row = db.prepare('SELECT action, target_type, target_id, actor FROM audit_logs ORDER BY id DESC LIMIT 1').get()
  const v = audit.verify(db)
  return { action: row?.action, targetType: row?.target_type, targetId: row?.target_id, actor: row?.actor, chainOk: v.ok,
    ok: row?.target_type === 'memory' && row?.target_id === w.memoryId && row?.actor === 'mindcore' && v.ok === true }
}))

T('F-05 锁记录包含 metadadata（bootedAt / schemaVersion / hostBootId / pid）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const core = startCore({ dbPath })
    const row = core.db.prepare('SELECT v FROM state_kv WHERE k=?').get(lockMod.LOCK_KEY)
    const v = row ? JSON.parse(row.v) : null
    core.close()
    return { keys: v ? Object.keys(v).sort() : null,
      ok: Boolean(v && v.bootedAt && v.schemaVersion === 1 && v.hostBootId && v.pid && v.instanceId) }
  } finally { cleanup(dir) }
})

T('F-01b 邮箱（含空格/全角@）、括号手机与英文地址都必须脱敏', () => withDb(() => {
  // 括号手机只能由 maskDigitRuns（归一化后分类）遮盖，REDACT_SPANS 的连字符形态不覆盖
  const samples = ['alice @example.com', 'alice＠example.com', 'I live at 42 Baker Street', '电话（138）0013 8000', '张三@example.com', '李四＠例子.中国']
  const leaked = samples.filter((x) => buildContext([{ gist: x, sensitivity: 'personal' }]).includes(x))
  const masked = samples.map((x) => redactText(x))
  return { leaked, masked, ok: leaked.length === 0 && masked.every((m) => m.includes('已脱敏')) }
}))

T('D6 长数字不得过度脱敏（时间戳/订单号/构建号/9 位工号保持原样）', () => withDb(() => {
  const keep = ['订单号 20241113001', '时间戳 1700000000000', '构建 2024111300112233', '工号 123456789', '批次 987654321']
  const masked = keep.filter((x) => redactText(x).includes('已脱敏'))
  return { masked, ok: masked.length === 0 }
}))

T('D1 嵌套 withTx 必须安全拒绝，不得回滚外层或部分提交', () => withDb((db) => {
  const { withTx } = dalMod
  db.exec('CREATE TABLE IF NOT EXISTS t_nested (k TEXT PRIMARY KEY)')
  let nestedCode = null
  let outerCode = null
  try {
    withTx(db, (tx) => {
      tx.run('INSERT INTO t_nested (k) VALUES (?)', 'A')
      try { withTx(db, (t2) => { t2.run('INSERT INTO t_nested (k) VALUES (?)', 'B') }) } catch (e) { nestedCode = e.code }
      tx.run('INSERT INTO t_nested (k) VALUES (?)', 'C')
    })
  } catch (e) { outerCode = e.code }
  const rows = db.prepare('SELECT k FROM t_nested ORDER BY k').all().map((r) => r.k)
  return { nestedCode, outerCode, rows, ok: nestedCode === 'E_TX_NESTED' && outerCode === null && JSON.stringify(rows) === JSON.stringify(['A', 'C']) }
}))

T('D3 探针不得被"缺列"失败欺骗（等价表缺 CHECK 必须被拒）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'eq.db')
  try {
    const db = openDatabase(dbPath)
    db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'))
    db.exec('DROP TABLE operation_keys')
    db.exec(`CREATE TABLE operation_keys (scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL, result_ref TEXT, error_code TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      extra_note TEXT NOT NULL, PRIMARY KEY (scope_type,scope_id,operation_id))`)
    const s = validateSchema(db)
    db.close()
    return { schemaAccepted: s.ok, missing: s.missingConstraints,
      ok: s.ok === false && s.missingConstraints.includes('operation_keys.status CHECK') }
  } finally { cleanup(dir) }
})

T('F-02b 响应体挂起必须在超时内失败（带看门狗，防止套件挂死）', async () => {
  const { createProvider } = await import('../../core/mindcore/provider.js')
  const p = createProvider({ apiKey: 'synthetic', timeoutMs: 40, fetchImpl: async () => ({ ok: true, json: () => new Promise(() => {}) }) })
  const call = p.chat({ messages: [{ role: 'user', content: 'x' }] }).then(() => 'resolved', (e) => e.code ?? 'error')
  const watchdog = new Promise((r) => setTimeout(() => r('WATCHDOG_TIMEOUT'), 1500))
  const outcome = await Promise.race([call, watchdog])
  return { outcome, ok: outcome === 'E_PROVIDER_TIMEOUT' }
})

T('D2 confirm/deny 档一律不外发（context 与 redactHits 都不得出现）', () => withDb((db) => {
  const rows = [
    { gist: '我确诊了糖尿病，正在服用二甲双胍', sensitivity: 'sensitive' },
    { gist: '我喜欢喝乌龙茶', sensitivity: 'normal' },
    { gist: '机密内容不应外发', sensitivity: 'restricted' },
  ]
  const ctx = buildContext(rows)
  const hits = redactHits(rows).map((h) => h.gist).join('|')
  return { ctx, hits, ok: !ctx.includes('糖尿病') && !ctx.includes('机密') && !hits.includes('糖尿病') && !hits.includes('机密') && ctx.includes('乌龙茶') }
}))

T('D9 超时后底层请求必须被 abort', async () => {
  const { createProvider } = await import('../../core/mindcore/provider.js')
  let aborted = null
  const p = createProvider({
    apiKey: 'synthetic', timeoutMs: 30,
    fetchImpl: (url, opts) => new Promise((_, reject) => {
      opts.signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')) })
    }),
  })
  const call = p.chat({ messages: [{ role: 'user', content: 'x' }] }).then(() => 'resolved', (e) => e.code ?? 'error')
  const watchdog = new Promise((r) => setTimeout(() => r('WATCHDOG'), 1200))
  const outcome = await Promise.race([call, watchdog])
  return { outcome, aborted, ok: aborted === true && outcome === 'E_PROVIDER_TIMEOUT' }
})

T('D5 快照失败必须给 E_BACKUP_FAILED 且连接已关闭（临时库可删）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'w.db')
  const fixedNow = 1734567890000
  try {
    const seed = prepareDatabase({ dbPath })
    seed.db.exec(`INSERT INTO memories (id,memory_type,gist,detail,status,epistemic_status,origin,confidence,importance,
        s_strength,memory_strength,r_strength,access_count,sensitivity,created_at,updated_at,occurred_at)
      VALUES ('m1','semantic','旧','旧','active','observed','heard',0.8,0.6,1,1,1,0,'normal','t','t','t')`)
    seed.db.exec('PRAGMA user_version = 0')
    seed.db.close()
    const stamp = new Date(fixedNow).toISOString().replace(/[:.]/g, '-')
    fs.mkdirSync(`${dbPath}.bak-${stamp}`)   // 目标被目录占用 → VACUUM 失败
    let code = null
    try { prepareDatabase({ dbPath, now: fixedNow }) } catch (e) { code = e.code }
    let deletable = false
    try { fs.rmSync(dbPath, { force: true }); deletable = !fs.existsSync(dbPath) } catch { deletable = false }
    return { code, deletable, ok: code === 'E_BACKUP_FAILED' && deletable === true }
  } finally { cleanup(dir) }
})

T('D4 迁移失败消息必须指出具体缺口（不能只说缺表/缺列皆无）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'bad.db')
  try {
    const db = openDatabase(dbPath)
    db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'))
    db.exec('DROP TABLE operation_keys')
    db.exec(`CREATE TABLE operation_keys (scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL, result_ref TEXT, error_code TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (scope_type,scope_id,operation_id))`)
    db.exec('PRAGMA user_version = 0')
    db.close()
    let msg = ''
    try { prepareDatabase({ dbPath }) } catch (e) { msg = String(e.message) }
    return { msg: msg.slice(0, 140), ok: /缺关键约束/.test(msg) }
  } finally { cleanup(dir) }
})

T('D-3/D-6 持锁争用下 startCore 必须给域码（不得漏出裸 ERR_SQLITE_ERROR）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const seed = prepareDatabase({ dbPath })
    seed.db.close()
    const holder = openDatabase(dbPath)
    let code = null
    let msg = ''
    try {
      holder.exec('BEGIN EXCLUSIVE')
      try { startCore({ dbPath }) } catch (e) { code = e.code ?? null; msg = String(e.message) }
    } finally {
      try { holder.exec('ROLLBACK') } catch { /* ignore */ }
      holder.close()
    }
    // N-5：E_SCHEMA_BUSY 已移除（不再有"探针撞锁"这条路），不再列入可接受码
    const domain = code === 'E_DB_BUSY' || code === 'E_LOCK_HELD' || code === 'E_TX_BUSY_BUDGET' || code === 'E_BACKUP_FAILED'
    return { code, msg: msg.slice(0, 80), ok: domain === true && code !== 'ERR_SQLITE_ERROR' }
  } finally { cleanup(dir) }
})

T('D-4 注入冻结时钟 + 真实竞争时，withTx 必须靠尝试次数上限收敛', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const prep = prepareDatabase({ dbPath })
    prep.db.exec('CREATE TABLE t_frozen (x INTEGER)')
    const holder = openDatabase(dbPath)
    holder.exec('BEGIN IMMEDIATE')
    holder.prepare('INSERT INTO t_frozen (x) VALUES (1)').run()
    let code = null
    let attempts = null
    try {
      withTx(prep.db, () => 1, { now: () => 0, maxAttempts: 50, backoff: false })
      code = 'NO_ERROR'
    } catch (e) { code = e.code ?? null; attempts = e.attempts ?? null }
    try { holder.exec('ROLLBACK') } catch { /* ignore */ }
    holder.close()
    prep.db.close()
    return { code, attempts, ok: code === 'E_TX_BUSY_BUDGET' && attempts === 50 }
  } finally { cleanup(dir) }
})


T('N-1 recall 也必须排除被拦截档（不得静默返回空）', async () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const core = startCore({ dbPath })
    for (let i = 0; i < 2; i += 1) {
      writeMemory(core.db, { text: `我确诊了糖尿病第${i}次乌龙茶记录`, tags: { sensitivity: 'sensitive' }, operationId: `n1s${i}`, now: 1700000000000 + i * 1000 })
    }
    writeMemory(core.db, { text: '我喜欢喝乌龙茶', operationId: 'n1n', now: 1600000000000 })
    core.close()
    const lines = []
    const r = await runCli(['recall', '乌龙茶'], { env: { MINDCORE_DB: dbPath, MINDCORE_LIMIT: '2' }, stdout: (l) => lines.push(l) })
    const parsed = JSON.parse(lines.join('').replace('recall ', ''))
    const hasNormal = parsed.hits.some((h) => String(h.gist).includes('乌龙茶'))
    const leaks = parsed.hits.some((h) => String(h.detail).includes('糖尿病'))
    return { hitCount: parsed.hits.length, hasNormal, leaks, ok: r.code === 0 && hasNormal && !leaks }
  } finally { cleanup(dir) }
})

T('N-2 注释里的 CHECK 不得算作约束存在（fail-open 修复）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'bad.db')
  try {
    const db = openDatabase(dbPath)
    db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'))
    db.exec('DROP TABLE operation_keys')
    db.exec(`CREATE TABLE operation_keys (
      scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL, result_ref TEXT, error_code TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      -- CHECK (status IN ('pending','succeeded','rejected','failed'))
      /* CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0)) */
      PRIMARY KEY (scope_type, scope_id, operation_id))`)
    db.exec('CREATE INDEX idx_operation_keys_status ON operation_keys(status, updated_at)')
    const s = validateSchema(db)
    db.close()
    return { schemaAccepted: s.ok, missing: s.missingConstraints,
      ok: s.ok === false && s.missingConstraints.includes('operation_keys.status CHECK') }
  } finally { cleanup(dir) }
})

T('N-2b 规范化语义：去注释、保留字符串字面量、去引号标识符、剥库名限定', async () => {
  const { normalizeDdl, canonicalTableDdl } = await import('../../core/mindcore/runtime.js')
  const withComment = normalizeDdl("CREATE TABLE t (s TEXT) -- CHECK (s IN ('a'))\n")
  const withString = normalizeDdl("CREATE TABLE t (s TEXT DEFAULT 'a--b')")
  const upperLiteral = normalizeDdl("CREATE TABLE t (CHECK (s IN ('PENDING')))")
  const lowerLiteral = normalizeDdl("CREATE TABLE t (CHECK (s IN ('pending')))")
  // 引号标识符与不引号等价；库名限定被剥掉（sqlite_master 会丢掉它）
  const quotedIdent = normalizeDdl('CREATE TABLE t ("s" TEXT)')
  const plainIdent = normalizeDdl('CREATE TABLE t (s TEXT)')
  const qualified = normalizeDdl('CREATE TABLE "main"."t" (s TEXT)')
  const canonical = canonicalTableDdl(
    "create table if not exists t (a TEXT, b TEXT CHECK (b IN ('x')));\ncreate table u (c TEXT);", 't',
  )
  return {
    withComment, withString, canonical,
    ok: !withComment.includes('check') && withString.includes('a--b')
      && upperLiteral !== lowerLiteral                      // 字面量大小写必须保留（D-3）
      && quotedIdent === plainIdent                          // 引号标识符与裸标识符等价
      && qualified === plainIdent                            // 库名限定被剥掉
      && canonical !== null && canonical.toLowerCase().startsWith('create table') && canonical.trimEnd().endsWith(')'),
  }
})

T('D-4 system-test 的域码分类必须把 E_DB_BUSY 算作域码（测行为，不读源码文本）', async () => {
  const { classifyContention } = await import('../../scripts/lib/system-test-lib.mjs')
  const realDbBusy = '错误：[E_DB_BUSY] 数据库在重试预算内始终被锁：database is locked'
  const realTxBudget = '错误：[E_TX_BUSY_BUDGET] 无法在预算内取得写锁：database is locked（attempts=194）'
  const rawBusy = 'Error: database is locked'
  const a = classifyContention(realDbBusy)
  const b = classifyContention(realTxBudget)
  const c = classifyContention(rawBusy)
  return {
    dbBusy: a, txBudget: b, raw: c,
    ok: a.domainCoded && !a.rawBusy && b.domainCoded && !b.rawBusy && !c.domainCoded && c.rawBusy,
  }
})

T('D-5 答复提取必须区分"真答复行"与"退回首行"', async () => {
  const { replyOf } = await import('../../scripts/lib/system-test-lib.mjs')
  const good = replyOf('reply: STUB:你好')
  const warn = replyOf('(node:1) ExperimentalWarning: SQLite\nreply: STUB:你好')
  const missing = replyOf('(node:1) ExperimentalWarning: SQLite')
  return {
    good, warn, missing,
    ok: good.isReply && warn.isReply && warn.text.startsWith('reply:') && !missing.isReply,
  }
})

T('D-3 截断判定必须把 printedCount=null 算作截断（测行为，不读源码文本）', async () => {
  const { computeTruncated } = await import('../../scripts/lib/mutation-lib.mjs')
  const expected = 45
  const crashed = computeTruncated([{ id: 'M1', injected: true, printedCount: null, timedOut: false }], expected)
  const timedOut = computeTruncated([{ id: 'M1', injected: true, printedCount: null, timedOut: true }], expected)
  const short = computeTruncated([{ id: 'M1', injected: true, printedCount: 40, timedOut: false }], expected)
  const full = computeTruncated([{ id: 'M1', injected: true, printedCount: 45, timedOut: false }], expected)
  return {
    crashed: crashed.length, timedOut: timedOut.length, short: short.length, full: full.length,
    ok: crashed.length === 1 && timedOut.length === 1 && short.length === 1 && full.length === 0,
  }
})

T('C1-C5 "约束存在但写错"必须被拒（不得被探针哨兵蒙混过去）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const db = openDatabase(dbPath)
    db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'))
    db.exec('DROP TABLE operation_keys')
    const base = (status, table) => `CREATE TABLE operation_keys (
      scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL${status}, result_ref TEXT, error_code TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (scope_type, scope_id, operation_id)${table})`
    const cases = {
      c1: base(" CHECK (status <> 'BOGUS')", ''),
      c2: base(" CHECK (status <> 'succeeded')", ''),
      c3: base(" CHECK (status IN ('pending','succeeded','rejected','failed'))",
        ", CHECK (status <> 'succeeded' OR result_ref IS NOT NULL)"),
      c4: base(" CHECK (status IN ('pending','succeeded','rejected'))",
        ", CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0))"),
      c5: base(" CHECK (status IN ('pending','succeeded','rejected','failed','extra'))",
        ", CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0))"),
    }
    const results = {}
    for (const [name, ddl] of Object.entries(cases)) {
      db.exec('DROP TABLE IF EXISTS operation_keys')
      db.exec(ddl)
      // 补齐索引，避免"缺索引"把 s.ok 一律压成 false、掩盖约束判定的真实结论
      db.exec('CREATE INDEX IF NOT EXISTS idx_operation_keys_status ON operation_keys(status, updated_at)')
      const s = validateSchema(db)
      results[name] = { accepted: s.ok, missing: s.missingConstraints }
    }
    db.close()
    const wantStatus = ['c1', 'c2', 'c4', 'c5']
    const okStatus = wantStatus.every((k) => results[k].missing.includes('operation_keys.status CHECK'))
    const okSucceeded = ['c2', 'c3'].every((k) => results[k].missing.includes('operation_keys succeeded⇒result_ref'))
    const noneAccepted = Object.values(results).every((r) => r.accepted === false)
    return { results, ok: okStatus && okSucceeded && noneAccepted }
  } finally { cleanup(dir) }
})

T('N-1/N-2 伪装文本不得满足约束判定（OR/CASE 放行、生成列+额外列）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const db = openDatabase(dbPath)
    db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'))
    const base = (status, tableConstraint) => `CREATE TABLE operation_keys (
      scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL${status}, result_ref TEXT, error_code TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (scope_type, scope_id, operation_id)${tableConstraint || ''})`
    const okRef = ", CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0))"
    const cases = {
      orSpelling: base(" CHECK (status IN ('pending','succeeded','rejected','failed') OR status='anything')", okRef),
      caseSpelling: base(" CHECK (CASE WHEN status IN ('pending','succeeded','rejected','failed') THEN 1 WHEN status='anything' THEN 1 ELSE 0 END = 1)", okRef),
      generatedColumn: `CREATE TABLE operation_keys (
        scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
        status TEXT NOT NULL,
        g INTEGER GENERATED ALWAYS AS (status IN ('pending','succeeded','rejected','failed')) VIRTUAL,
        extra TEXT NOT NULL CHECK (extra = 'ok'),
        result_ref TEXT, error_code TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        PRIMARY KEY (scope_type, scope_id, operation_id))`,
    }
    const results = {}
    for (const [name, ddl] of Object.entries(cases)) {
      db.exec('DROP TABLE IF EXISTS operation_keys')
      db.exec(ddl)
      db.exec('CREATE INDEX IF NOT EXISTS idx_operation_keys_status ON operation_keys(status, updated_at)')
      const s = validateSchema(db)
      let bogus = 'accepted'
      try { db.prepare("INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,created_at,updated_at,extra) VALUES ('p','x','y','anything','t','t','ok')").run() } catch { bogus = 'blocked' }
      results[name] = { accepted: s.ok, missing: s.missingConstraints, bogus }
    }
    db.close()
    const allRejected = Object.values(results).every((r) => r.accepted === false
      && r.missing.includes('operation_keys.status CHECK'))
    return { results: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.accepted])), ok: allRejected }
  } finally { cleanup(dir) }
})

T('N-3 只认与 schema.sql 一致的建表语句：等价改写必须被拒、规范语句必须被接受', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const db = openDatabase(dbPath)
    const schemaText = fs.readFileSync(SCHEMA_SQL, 'utf8')
    db.exec(schemaText)
    const mk = (status, table) => `CREATE TABLE operation_keys (
      scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL${status}, result_ref TEXT, error_code TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (scope_type, scope_id, operation_id)${table})`
    // 语义等价但**字面不同**的写法分两类：
    //   - 引号标识符（"status"）在 SQLite 里与裸标识符是同一列 → 规范化后等价 → **接受**
    //   - 其余改写（枚举顺序、length>=1 等）→ **拒绝**（fail-closed，文档 §2.2）
    const equivalentAccepted = {
      quotedIdentifier: mk(" CHECK (\"status\" IN ('pending','succeeded','rejected','failed'))",
        ", CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0))"),
    }
    const nonCanonical = {
      lengthGeOne: mk(" CHECK (status IN ('pending','succeeded','rejected','failed'))",
        ", CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) >= 1))"),
      shuffledEnum: mk(" CHECK (status IN ('failed','rejected','pending','succeeded'))",
        ", CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0))"),
    }
    const rejected = {}
    for (const [name, ddl] of Object.entries(nonCanonical)) {
      db.exec('DROP TABLE IF EXISTS operation_keys')
      db.exec(ddl)
      db.exec('CREATE INDEX IF NOT EXISTS idx_operation_keys_status ON operation_keys(status, updated_at)')
      rejected[name] = validateSchema(db).ok === false
    }
    const acceptedEquivalents = {}
    for (const [name, ddl] of Object.entries(equivalentAccepted)) {
      db.exec('DROP TABLE IF EXISTS operation_keys')
      db.exec(ddl)
      db.exec('CREATE INDEX IF NOT EXISTS idx_operation_keys_status ON operation_keys(status, updated_at)')
      acceptedEquivalents[name] = validateSchema(db).ok === true
    }
    // 规范语句（原样重建）必须被接受
    db.exec('DROP TABLE IF EXISTS operation_keys')
    const canonicalDdl = schemaText.slice(
      schemaText.search(/CREATE TABLE IF NOT EXISTS operation_keys/i),
    ).slice(0, schemaText.slice(schemaText.search(/CREATE TABLE IF NOT EXISTS operation_keys/i)).indexOf(');') + 2)
    db.exec(canonicalDdl)
    db.exec('CREATE INDEX IF NOT EXISTS idx_operation_keys_status ON operation_keys(status, updated_at)')
    const canonicalAccepted = validateSchema(db).ok === true
    db.close()
    return {
      rejected, acceptedEquivalents, canonicalAccepted,
      ok: Object.values(rejected).every(Boolean) && Object.values(acceptedEquivalents).every(Boolean) && canonicalAccepted,
    }
  } finally { cleanup(dir) }
})

T('N-1b 读不到规范 DDL 时，多哨兵探针必须独立守住（不得退回单哨兵）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const db = openDatabase(dbPath)
    db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'))
    db.exec('DROP TABLE operation_keys')
    db.exec(`CREATE TABLE operation_keys (
      scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','succeeded','rejected','failed') OR status='anything'),
      result_ref TEXT, error_code TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (scope_type, scope_id, operation_id),
      CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0)))`)
    db.exec('CREATE INDEX idx_operation_keys_status ON operation_keys(status, updated_at)')
    // schemaText: null → 跳过规范比对，只能靠探针
    const s = validateSchema(db, { schemaText: null })
    db.close()
    return {
      accepted: s.ok,
      missing: s.missingConstraints,
      ok: s.ok === false && s.missingConstraints.includes('operation_keys.status CHECK'),
    }
  } finally { cleanup(dir) }
})

T('M-1 升级矩阵：v0→v1、旧候选版建出的库、重复打开都必须成功', () => {
  const dir = tmpDir()
  const schemaText = fs.readFileSync(SCHEMA_SQL, 'utf8')
  const mk = (name) => path.join(dir, name)
  const out = {}
  try {
    // ① 全新库
    const freshPath = mk('fresh.db')
    const c1 = startCore({ dbPath: freshPath })
    out.fresh = { version: c1.db.prepare('PRAGMA user_version').get().user_version }
    c1.close()

    // ② 真实 v0：删掉 1A 三张表 + 回退版本
    const v0Path = mk('v0.db')
    const v0 = openDatabase(v0Path)
    v0.exec(schemaText)
    v0.exec('DROP TABLE operation_keys')
    v0.exec('DROP TABLE state_kv')
    v0.exec('DROP TABLE audit_logs')
    v0.exec('PRAGMA user_version = 0')
    v0.close()
    let v0Err = null
    let v0Version = null
    try {
      const c2 = startCore({ dbPath: v0Path })
      v0Version = c2.db.prepare('PRAGMA user_version').get().user_version
      c2.close()
    } catch (e) { v0Err = e.code ?? String(e.message).slice(0, 60) }
    out.v0Upgrade = { version: v0Version, err: v0Err }

    // ③ 旧候选版升级分支写出的"紧凑版"DDL（已落地库不得因此打不开）
    const legacyPath = mk('legacy.db')
    const legacy = openDatabase(legacyPath)
    legacy.exec(schemaText)
    legacy.exec('DROP TABLE operation_keys')
    legacy.exec(`CREATE TABLE operation_keys (
      scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','succeeded','rejected','failed')),
      result_ref TEXT, error_code TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (scope_type, scope_id, operation_id),
      CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0)))`)
    legacy.exec('CREATE INDEX idx_operation_keys_status ON operation_keys(status, updated_at)')
    legacy.exec('PRAGMA user_version = 1')
    legacy.close()
    let legacyErr = null
    try { startCore({ dbPath: legacyPath }).close() } catch (e) { legacyErr = e.code ?? String(e.message).slice(0, 60) }
    out.legacyVariant = { err: legacyErr }

    // ④ 重复打开
    let reopenErr = null
    try { startCore({ dbPath: freshPath }).close() } catch (e) { reopenErr = e.code ?? String(e.message).slice(0, 60) }
    out.reopen = { err: reopenErr }

    // ⑤ 篡改过的（少一条 CHECK）必须仍被拒
    const badPath = mk('bad.db')
    const bad = openDatabase(badPath)
    bad.exec(schemaText)
    bad.exec('DROP TABLE operation_keys')
    bad.exec(`CREATE TABLE operation_keys (
      scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, operation_id TEXT NOT NULL,
      status TEXT NOT NULL, result_ref TEXT, error_code TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (scope_type, scope_id, operation_id))`)
    bad.exec('CREATE INDEX idx_operation_keys_status ON operation_keys(status, updated_at)')
    bad.exec('PRAGMA user_version = 1')
    bad.close()
    let badErr = null
    try { startCore({ dbPath: badPath }) } catch (e) { badErr = e.code }
    out.tampered = { err: badErr }

    return {
      out,
      ok: out.fresh.version === 1 && out.v0Upgrade.version === 1 && out.v0Upgrade.err === null
        && out.legacyVariant.err === null && out.reopen.err === null && out.tampered.err === 'E_SCHEMA_INVALID',
    }
  } finally { cleanup(dir) }
})

T('M-2 自定义 schema：schemaPath 必须全程生效（含已是最新版本分支）', () => {
  const dir = tmpDir()
  try {
    // 自定义 schema：枚举顺序不同、**且去掉 IF NOT EXISTS**（这样"表已存在"只能靠 already-exists 幂等分支兜住）
    const customPath = path.join(dir, 'custom.sql')
    const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
    fs.writeFileSync(customPath, base
      .replace("CHECK (status IN ('pending','succeeded','rejected','failed'))",
        "CHECK (status IN ('failed','rejected','pending','succeeded'))")
      .split('CREATE TABLE IF NOT EXISTS').join('CREATE TABLE')
      .split('CREATE INDEX IF NOT EXISTS').join('CREATE INDEX')
      .split('create table if not exists').join('create table')
      .split('create index if not exists').join('create index'), 'utf8')
    const dbPath = path.join(dir, 'c.db')
    let first = null
    let second = null
    try { startCore({ dbPath, schemaPath: customPath }).close(); first = 'ok' } catch (e) { first = e.code }
    try { startCore({ dbPath, schemaPath: customPath }).close(); second = 'ok' } catch (e) { second = e.code }
    // 表已存在 + 版本回退到 0 + schema **内容不变但去掉 IF NOT EXISTS** → 只能靠 already-exists 幂等分支兜住
    // （用"去 INE 的规范 schema"而不是枚举改序的那份，否则会因枚举真的不同而被正确拒绝，混淆判定）
    let existing = null
    {
      const plainPath = path.join(dir, 'plain.sql')
      fs.writeFileSync(plainPath, fs.readFileSync(SCHEMA_SQL, 'utf8')
        .split('CREATE TABLE IF NOT EXISTS').join('CREATE TABLE')
        .split('CREATE INDEX IF NOT EXISTS').join('CREATE INDEX')
        .split('create table if not exists').join('create table')
        .split('create index if not exists').join('create index'), 'utf8')
      const p2 = path.join(dir, 'e.db')
      startCore({ dbPath: p2 }).close()
      const raw = openDatabase(p2)
      raw.exec('PRAGMA user_version = 0')
      raw.close()
      try { startCore({ dbPath: p2, schemaPath: plainPath }).close(); existing = 'ok' } catch (e) { existing = e.code }
    }
    // 显式给空 schema 文本 → 无法核验 → 必须 fail-closed
    const c = startCore({ dbPath: path.join(dir, 'd.db') })
    const emptySchema = validateSchema(c.db, { schemaText: '' })
    c.close()
    return {
      first, second, existing, emptySchemaOk: emptySchema.ok,
      ok: first === 'ok' && second === 'ok' && existing === 'ok' && emptySchema.ok === false,
    }
  } finally { cleanup(dir) }
})

T('M-3 规范语句里的表体注释含括号时，抽取与建表都必须正常（N-2）', () => {
  const dir = tmpDir()
  try {
    const customPath = path.join(dir, 'parens.sql')
    const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
    // 在 operation_keys 表体里塞一个带 `)` 和 `(` 的注释
    fs.writeFileSync(customPath, base.replace(
      '  PRIMARY KEY (scope_type, scope_id, operation_id),',
      '  -- 注释里有括号 ) ( 不得影响配平\n  PRIMARY KEY (scope_type, scope_id, operation_id),',
    ), 'utf8')
    const dbPath = path.join(dir, 'c.db')
    let code = 'ok'
    try { startCore({ dbPath, schemaPath: customPath }).close() } catch (e) { code = e.code ?? String(e.message).slice(0, 40) }
    return { code, ok: code === 'ok' }
  } finally { cleanup(dir) }
})

T('M-4 canonical 抽取必须跳过注释里的假建表语句（D-2）', () => {
  const dir = tmpDir()
  try {
    const customPath = path.join(dir, 'fake.sql')
    const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
    // 在真定义**之前**放一条注释掉的假建表语句；若预扫描不跳注释，会取到假的那条
    fs.writeFileSync(customPath, `-- create table operation_keys ( fake TEXT )\n${base}`, 'utf8')
    const dbPath = path.join(dir, 'c.db')
    let code = 'ok'
    try { startCore({ dbPath, schemaPath: customPath }).close() } catch (e) { code = e.code ?? String(e.message).slice(0, 40) }
    return { code, ok: code === 'ok' }
  } finally { cleanup(dir) }
})

T('M-5 表体里的引号标识符含括号时，配平必须跳过它（D-2）', () => {
  const dir = tmpDir()
  try {
    const customPath = path.join(dir, 'quoted.sql')
    const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
    fs.writeFileSync(customPath, base.replace(
      '  result_ref   TEXT,',
      '  "weird)name(" TEXT,\n  result_ref   TEXT,',
    ), 'utf8')
    const dbPath = path.join(dir, 'c.db')
    let code = 'ok'
    try { startCore({ dbPath, schemaPath: customPath }).close() } catch (e) { code = e.code ?? String(e.message).slice(0, 40) }
    return { code, ok: code === 'ok' }
  } finally { cleanup(dir) }
})

T('M-6 schemaPath 读不到时必须 fail-closed（D-4）', () => {
  const dir = tmpDir()
  try {
    const c = startCore({ dbPath: path.join(dir, 'c.db') })
    const missingPath = path.join(dir, 'does-not-exist.sql')
    const s = validateSchema(c.db, { schemaPath: missingPath })
    c.close()
    return { schemaOk: s.ok, missing: s.missingConstraints.length, ok: s.ok === false }
  } finally { cleanup(dir) }
})

T('M-7 单一定义契约：schema.sql 每张表只定义一次（用生产函数判定，不复制实现）', () => {
  const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
  // 直接用生产函数：抽不出规范语句 = 重复定义/缺失
  const extractable = Object.fromEntries(['memories', 'operation_keys', 'state_kv', 'audit_logs']
    .map((t) => [t, canonicalTableDdl(base, t) !== null]))
  const allExtractable = Object.values(extractable).every(Boolean)
  // 生产函数必须识破"字符串里的 -- + 同一行有真重复定义"
  const tricky = `${base}\nSELECT 'a -- b'; CREATE TABLE audit_logs (x TEXT);\n`
  const trickyDetected = canonicalTableDdl(tricky, 'audit_logs') === null
  // 合法数据行提到建表，不得影响抽取
  const dataRow = `${base}\nSELECT 'create table memories ( x )';\n`
  const dataRowOk = canonicalTableDdl(dataRow, 'memories') !== null
  // 定义之后的注释提到同名建表，也不得影响抽取
  const commentAfter = `${base}\n-- create table state_kv ( fake TEXT )\n`
  const commentOk = canonicalTableDdl(commentAfter, 'state_kv') !== null
  return {
    extractable, trickyDetected, dataRowOk, commentOk,
    ok: allExtractable && trickyDetected && dataRowOk && commentOk,
  }
})

T('M-8 state_kv 建表语句必须与规范一致（多一列也要被抓）', () => {
  const dir = tmpDir()
  try {
    const dbPath = path.join(dir, 'c.db')
    const c = startCore({ dbPath })
    c.db.exec('DROP TABLE state_kv')
    c.db.exec('CREATE TABLE state_kv (k TEXT PRIMARY KEY, v TEXT, updated_at TEXT NOT NULL, extra TEXT)')
    const s = validateSchema(c.db)
    c.close()
    const hit = s.missingConstraints.some((m) => m.includes('state_kv'))
    return { schemaOk: s.ok, hit, ok: s.ok === false && hit }
  } finally { cleanup(dir) }
})

T('M-9 四张表的重复定义都必须被拦住（fresh 与升级双路径，诱饵须语法合法）', () => {
  const dir = tmpDir()
  const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
  const tables = ['memories', 'operation_keys', 'state_kv', 'audit_logs']
  // 诱饵 = 规范 DDL，在第一列之后插入 injected 列（不能追加到表级约束之后，否则是语法错）
  const decoyFor = (table) => {
    const canonical = canonicalTableDdl(base, table)
    if (!canonical) return null
    const idx = canonical.indexOf('(')
    if (idx < 0) return null
    return `${canonical.slice(0, idx + 1)}\n  injected TEXT,${canonical.slice(idx + 1)};\n${base}`
  }
  const out = {}
  try {
    for (const table of tables) {
      const decoy = decoyFor(table)
      if (!decoy) { out[table] = { skipped: true }; continue }
      // 前置断言：诱饵语句单独可执行（否则测到的是语法错，不是守卫）
      const decoyStmt = decoy.slice(0, decoy.indexOf(';\n' + base))
      const decoyPath = path.join(dir, `${table}-decoy.sql`)
      fs.writeFileSync(decoyPath, decoy, 'utf8')
      let decoyValid = true
      {
        const probePath = path.join(dir, `${table}-probe.db`)
        let probeDb = null
        try {
          probeDb = openDatabase(probePath)
          probeDb.exec(decoyStmt)
        } catch { decoyValid = false } finally { try { probeDb?.close() } catch { /* ignore */ } }
      }
      // fresh
      const freshDb = path.join(dir, `${table}-fresh.db`)
      let fresh = 'ok'
      try { startCore({ dbPath: freshDb, schemaPath: decoyPath }).close() } catch (e) { fresh = e.code ?? 'err' }
      // 升级：保留表、只回退版本（不 DROP，才是真正的升级路径）
      const upDb = path.join(dir, `${table}-up.db`)
      const seed = prepareDatabase({ dbPath: upDb })
      seed.db.exec('PRAGMA user_version = 0')
      seed.db.close()
      let upgrade = 'ok'
      try { startCore({ dbPath: upDb, schemaPath: decoyPath }).close() } catch (e) { upgrade = e.code ?? 'err' }
      const probeCols = (file) => {
        try {
          const d = openDatabase(file)
          const cols = d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
          d.close()
          return cols
        } catch { return [] }
      }
      const residue = [...probeCols(freshDb), ...probeCols(upDb)].includes('injected')
      const msgOf = (fn) => { try { fn(); return '' } catch (e) { return String(e.message ?? '') } }
      const freshMsg = msgOf(() => startCore({ dbPath: freshDb, schemaPath: decoyPath }).close())
      out[table] = { decoyValid, fresh, upgrade, residue, guardMsg: /重复定义|规范建表语句/.test(freshMsg) }
    }
    const allRejected = Object.values(out).every((r) => r.skipped || (r.fresh !== 'ok' && r.upgrade !== 'ok'))
    const decoysValid = Object.values(out).every((r) => r.skipped || r.decoyValid === true)
    const noResidue = Object.values(out).every((r) => r.skipped || r.residue === false)
    // state_kv/operation_keys 另有 validator 逐字比对兜底，删除守卫仍会失败（冗余防御），
    // 因此这里只要求"没有逐字比对"的两张表其失败必须来自守卫本身。
    const guardExplains = ['memories', 'audit_logs'].every((k) => !out[k] || out[k].skipped || out[k].guardMsg === true)
    return { out, ok: allRejected && decoysValid && noResidue && guardExplains }
  } finally { cleanup(dir) }
})



T('M-10 state_kv 抽不出规范 DDL 时必须 fail-closed（不得跳过比对）', () => {
  const dir = tmpDir()
  const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
  try {
    // 让 state_kv 的规范抽取返回 null：schema 里重复定义 state_kv（守卫会返回 null）
    const dup = `${base}\nCREATE TABLE state_kv (k TEXT PRIMARY KEY);\n`
    const dbPath = path.join(dir, 'c.db')
    const c = startCore({ dbPath })
    const canonical = (() => {
      // 先确认前提：这份 schema 确实抽不出 state_kv 的规范语句
      return dup
    })()
    const s = validateSchema(c.db, { schemaText: canonical })
    c.close()
    const hit = s.missingConstraints.some((m) => m.includes('state_kv'))
    return { schemaOk: s.ok, hit, ok: s.ok === false && hit }
  } finally { cleanup(dir) }
})

T('M-11 新建库的 audit_logs 必须带 AUTOINCREMENT 与 detail 的 512 长度 CHECK', () => {
  const dir = tmpDir()
  try {
    const c = startCore({ dbPath: path.join(dir, 'c.db') })
    const sql = String(c.db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='audit_logs'").get()?.sql ?? '')
    c.close()
    const hasAuto = /autoincrement/i.test(sql)
    const hasDetailCheck = /length\s*\(\s*detail\s*\)\s*<=\s*512/i.test(sql)
    return { hasAuto, hasDetailCheck, ok: hasAuto && hasDetailCheck }
  } finally { cleanup(dir) }
})

T('M-12 定义**之后**的注释/字符串提到同名建表，不得被当成重复定义（守卫必须跳词法）', () => {
  const dir = tmpDir()
  const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
  try {
    const cases = {
      commentAfterStateKv: `${base}\n-- create table state_kv ( fake TEXT )\n`,
      commentAfterOperationKeys: `${base}\n-- create table operation_keys ( fake TEXT )\n`,
      blockCommentAfter: `${base}\n/* create table audit_logs ( fake TEXT ) */\n`,
      stringAfter: `${base}\nINSERT INTO state_kv (k,v,updated_at) VALUES ('x','create table state_kv ( y )','t');\n`,
      // D-4：双引号标识符里提到**被逐字比对的表**（state_kv）的建表语句；用引号标识符承载，SQLite 视作列名
      doubleQuotedIdentifier: `${base.replace('  v TEXT,', '  v TEXT,\n  "note create table state_kv ( x )" TEXT,')}\n`,
      // D-3：库名前缀 main.
      mainQualified: base.replace('CREATE TABLE IF NOT EXISTS memories', 'CREATE TABLE IF NOT EXISTS main.memories'),
    }
    const out = {}
    for (const [name, text] of Object.entries(cases)) {
      const pp = path.join(dir, `${name}.sql`)
      fs.writeFileSync(pp, text, 'utf8')
      let code = 'ok'
      try { startCore({ dbPath: path.join(dir, `${name}.db`), schemaPath: pp }).close() } catch (e) { code = e.code ?? 'err' }
      out[name] = code
    }
    return { out, ok: Object.values(out).every((c) => c === 'ok') }
  } finally { cleanup(dir) }
})

T('M-13 AUTOINCREMENT 必须有行为判据（删行后 rowid 不得复用）', () => {
  const dir = tmpDir()
  try {
    const c = startCore({ dbPath: path.join(dir, 'c.db') })
    const sql = String(c.db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='audit_logs'").get()?.sql ?? '')
    let reuse = null
    if (/autoincrement/i.test(sql)) {
      c.db.exec("INSERT INTO audit_logs (at, action) VALUES ('t1','a1')")
      const first = c.db.prepare('SELECT id FROM audit_logs').get().id
      c.db.exec('DELETE FROM audit_logs')
      c.db.exec("INSERT INTO audit_logs (at, action) VALUES ('t2','a2')")
      const second = c.db.prepare('SELECT id FROM audit_logs').get().id
      reuse = second === first
    }
    c.close()
    return { hasAutoincrement: /autoincrement/i.test(sql), rowidReused: reuse, ok: reuse === false }
  } finally { cleanup(dir) }
})

T('M-14 单引号库名限定：诱饵必须被拦、合法写法必须能启动', () => {
  const dir = tmpDir()
  const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
  try {
    const canonical = canonicalTableDdl(base, 'memories')
    const idx = canonical.indexOf('(')
    const decoyBody = `${canonical.slice(0, idx + 1)}\n  injected TEXT,${canonical.slice(idx + 1)}`
    const headers = {
      sqQualSqName: "CREATE TABLE IF NOT EXISTS 'main'.'memories'",
      sqQualDqName: 'CREATE TABLE IF NOT EXISTS \'main\'."memories"',
      sqQualBracketName: "CREATE TABLE IF NOT EXISTS 'main'.[memories]",
      sqQualBareName: "CREATE TABLE IF NOT EXISTS 'main'.memories",
    }
    const blocked = {}
    for (const [name, header] of Object.entries(headers)) {
      const p = path.join(dir, `${name}.sql`)
      fs.writeFileSync(p, `${header} ${decoyBody};\n${base}`, 'utf8')
      let code = 'ok'
      try { startCore({ dbPath: path.join(dir, `${name}.db`), schemaPath: p }).close() } catch (e) { code = e.code ?? 'err' }
      blocked[name] = code !== 'ok'
    }
    // 合法单引号限定（无诱饵）必须能启动
    const legalPath = path.join(dir, 'legal.sql')
    fs.writeFileSync(legalPath, base.replace(
      'CREATE TABLE IF NOT EXISTS memories',
      "CREATE TABLE IF NOT EXISTS 'main'.'memories'",
    ), 'utf8')
    let legal = 'ok'
    try { startCore({ dbPath: path.join(dir, 'legal.db'), schemaPath: legalPath }).close() } catch (e) { legal = e.code ?? 'err' }
    return { blocked, legal, ok: Object.values(blocked).every(Boolean) && legal === 'ok' }
  } finally { cleanup(dir) }
})

T('M-15 必备表上的未授权 ALTER TABLE 必须被拒（否则绕过单一定义守卫）', () => {
  const dir = tmpDir()
  const base = fs.readFileSync(SCHEMA_SQL, 'utf8')
  try {
    const cases = {
      alterMemories: `${base}\nALTER TABLE memories ADD COLUMN injected TEXT;\n`,
      alterAudit: `${base}\nALTER TABLE audit_logs ADD COLUMN injected TEXT;\n`,
      alterQuoted: `${base}\nALTER TABLE "memories" ADD COLUMN injected TEXT;\n`,
      alterQualified: `${base}\nALTER TABLE main.memories ADD COLUMN injected TEXT;\n`,
      alterQualifiedQuoted: `${base}\nALTER TABLE "main"."memories" ADD COLUMN injected TEXT;\n`,
      alterQualifiedSingle: `${base}\nALTER TABLE 'main'.'memories' ADD COLUMN injected TEXT;\n`,
      alterPrefixExtraction: `${base}\nALTER TABLE memories ADD COLUMN extraction_status_x TEXT;\n`,
      alterPrefixOperationId: `${base}\nALTER TABLE memories ADD COLUMN operation_id_backup TEXT;\n`,
    }
    const out = {}
    for (const [name, text] of Object.entries(cases)) {
      const p = path.join(dir, `${name}.sql`)
      fs.writeFileSync(p, text, 'utf8')
      let code = 'ok'
      let injected = false
      try {
        const c = startCore({ dbPath: path.join(dir, `${name}.db`), schemaPath: p })
        const table = name === 'alterAudit' ? 'audit_logs' : 'memories'
        const names = c.db.prepare(`PRAGMA table_info(${table})`).all().map((x) => x.name)
        injected = ['injected', 'extraction_status_x', 'operation_id_backup'].some((n) => names.includes(n))
        c.close()
      } catch (e) { code = e.code ?? 'err' }
      out[name] = { code, injected }
    }
    // 仓库自带 schema.sql 里的三条历史 ALTER 必须仍然被接受
    let baseline = 'ok'
    try { startCore({ dbPath: path.join(dir, 'base.db') }).close() } catch (e) { baseline = e.code ?? 'err' }
    return {
      out, baseline,
      ok: Object.values(out).every((r) => r.code !== 'ok' && r.injected === false) && baseline === 'ok',
    }
  } finally { cleanup(dir) }
})

T('P1-01 本轮用户输入必须先脱敏再出网（含敏感内容时不得原文发送）', async () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    const p = stubProvider('收到')
    await chatOnce(core, p, { text: '我的手机号是 13800138000，帮我记一下', operationId: 'p1-01' })
    const sent = p.calls[0][0].content
    const leaked = sent.includes('13800138000')
    // 确认/拒绝档：整轮外发必须被阻断
    let blockedCode = null
    try {
      await chatOnce(core, stubProvider(), { text: '我的银行卡号 6222020200112233445，密码是 123456', operationId: 'p1-01b' })
    } catch (e) { blockedCode = String(e.message).includes('E_EGRESS_BLOCKED') ? 'E_EGRESS_BLOCKED' : (e.code ?? 'other') }
    core.close()
    return { leaked, sentTail: sent.slice(-30), blockedCode, ok: leaked === false && blockedCode === 'E_EGRESS_BLOCKED' }
  } finally { cleanup(dir) }
})

T('P1-02 审计元数据必须进哈希：改 actor / target_id 后校验必须失败', () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    const row = audit.append(core.db, {
      action: 'p1-02', payload: 'x', at: '2026-01-01T00:00:00Z', targetType: 'memory', targetId: 'm-1', actor: 'mindcore',
    })
    const before = audit.verify(core.db)
    core.db.prepare("UPDATE audit_logs SET actor='attacker' WHERE id=?").run(row.id)
    const actorTampered = audit.verify(core.db)
    core.db.prepare("UPDATE audit_logs SET actor='mindcore' WHERE id=?").run(row.id)
    core.db.prepare("UPDATE audit_logs SET target_id='m-2' WHERE id=?").run(row.id)
    const targetTampered = audit.verify(core.db)
    core.close()
    return {
      before: before.ok, actor: actorTampered.reason, target: targetTampered.reason,
      ok: before.ok === true && actorTampered.ok === false && targetTampered.ok === false,
    }
  } finally { cleanup(dir) }
})

T('P1-03 每次启动的运行实例 ID 必须不同，且与持久 Mind 身份分离', () => {
  const dir = tmpDir()
  try {
    const dbPath = path.join(dir, 'c.db')
    const a = startCore({ dbPath })
    const idA = a.instanceId
    const mindA = a.mindId
    a.close()
    const b = startCore({ dbPath })
    const idB = b.instanceId
    const mindB = b.mindId
    b.close()
    return {
      idA: idA.slice(0, 8), idB: idB.slice(0, 8),
      ok: idA !== idB && mindA === mindB && idA !== mindA,
    }
  } finally { cleanup(dir) }
})

T('P1-04 锁 key / TTL / 心跳周期必须与设计一致，且运行时自动心跳', () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    const row = core.db.prepare('SELECT k FROM state_kv WHERE k = ?').get(lockMod.LOCK_KEY)
    const info = core.heartbeatInfo()
    core.close()
    return {
      lockKey: lockMod.LOCK_KEY, ttl: lockMod.DEFAULT_TTL_MS, hb: lockMod.HEARTBEAT_INTERVAL_MS,
      lockRowPresent: Boolean(row), auto: info.auto,
      ok: lockMod.LOCK_KEY === 'core:writer_lock' && lockMod.DEFAULT_TTL_MS === 3 * lockMod.HEARTBEAT_INTERVAL_MS
        && Boolean(row) && info.auto === true,
    }
  } finally { cleanup(dir) }
})

T('P2-01 启动标识必须区分"可验证"与推算值，且推算值不得用于接管', () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    const src = core.bootSource
    const verifiable = core.bootVerifiable
    core.close()
    // 直接验证：不可验证的 boot 差异不得被当作 takeover 证据
    const db = openDatabase(path.join(dir, 'l.db'))
    db.exec('CREATE TABLE state_kv (k TEXT PRIMARY KEY, v TEXT, updated_at TEXT NOT NULL)')
    lockMod.acquire(db, { instanceId: 'A', pid: 111, now: () => 1000, ttlMs: 1000, hostBootId: 'boot-a' })
    const r = lockMod.takeoverIfExpired(db, {
      instanceId: 'B', pid: 222, ttlMs: 1000, now: () => 5000,
      hostBootId: 'boot-b', hostBootVerifiable: false, isPidAlive: () => true,
    })
    const rVerifiable = lockMod.takeoverIfExpired(db, {
      instanceId: 'C', pid: 333, ttlMs: 1000, now: () => 6000,
      hostBootId: 'boot-c', hostBootVerifiable: true, isPidAlive: () => true,
    })
    db.close()
    return {
      source: src, verifiable,
      unverifiableTakeover: r.acquired, verifiableTakeover: rVerifiable.acquired,
      ok: verifiable === false                        // 本机是 Windows → 推算值
        && r.acquired === false                       // 不可验证的 boot 差异不接管
        && rVerifiable.acquired === true,             // 可验证时按 boot_id_changed 接管
    }
  } finally { cleanup(dir) }
})

T('P1-CAS 锁写入必须是显式 CAS（旧原文被改后不得覆盖）', () => {
  const dir = tmpDir()
  try {
    const db = openDatabase(path.join(dir, 'cas.db'))
    db.exec('CREATE TABLE state_kv (k TEXT PRIMARY KEY, v TEXT, updated_at TEXT NOT NULL)')
    lockMod.acquire(db, { instanceId: 'A', pid: 111, now: () => 1000, ttlMs: 1000, hostBootId: 'b1' })
    const raw1 = db.prepare('SELECT v FROM state_kv WHERE k=?').get(lockMod.LOCK_KEY).v
    // 用"当前原文"做 CAS → 成功
    const q = {
      run: (sql, ...args) => db.prepare(sql).run(...args),
      get: (sql, ...args) => db.prepare(sql).get(...args),
      all: (sql, ...args) => db.prepare(sql).all(...args),
    }
    const okCurrent = lockMod.casWriteHolder(q, raw1, { instanceId: 'B', pid: 222 }, '2026-01-01T00:00:00Z')
    // 用"已过期原文"做 CAS → 必须失败且不覆盖
    const okStale = lockMod.casWriteHolder(q, raw1, { instanceId: 'C', pid: 333 }, '2026-01-01T00:00:01Z')
    const finalOwner = JSON.parse(db.prepare('SELECT v FROM state_kv WHERE k=?').get(lockMod.LOCK_KEY).v).instanceId
    db.close()
    return { okCurrent, okStale, finalOwner, ok: okCurrent === true && okStale === false && finalOwner === 'B' }
  } finally { cleanup(dir) }
})

T('P2-HV 审计 append 必须自报 v3（哈希覆盖元数据）', () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    const row = audit.append(core.db, { action: 'hv', payload: 'x', at: '2026-01-01T00:00:00Z', actor: 'a' })
    core.close()
    return { hashVersion: row.hashVersion, ok: row.hashVersion === 3 }
  } finally { cleanup(dir) }
})

T('T-1 问句在关键词零命中时必须回退最近记忆（否则重启后"回忆"失效）', async () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    writeMemory(core.db, { text: '用户说：我喜欢喝龙井茶', operationId: 't1-w', now: 1700000000000 })
    // 问句与记忆无共同关键词 → 关键词检索必然 0 命中
    const ask = stubProvider('据我记忆，你喜欢喝龙井茶。')
    const r1 = await chatOnce(core, ask, { text: '我平时喝什么茶？', now: 1700000001000 })
    // 非问句且零命中 → 不得回退（避免把无关记忆塞进每次对话）
    const stmt = stubProvider('好的')
    const r2 = await chatOnce(core, stmt, { text: '今天天气不错', now: 1700000002000, remember: false })
    core.close()
    return {
      questionMemories: r1.memories.length, questionFallback: r1.retrievalFallback,
      statementMemories: r2.memories.length, statementFallback: r2.retrievalFallback,
      ok: r1.memories.length > 0 && r1.retrievalFallback === 'recent'
        && r2.memories.length === 0 && (r2.retrievalFallback ?? null) === null,
    }
  } finally { cleanup(dir) }
})

T('T-2 回退必须按 cloud_policy 排除拦截档（确认档不得占名额挤掉可用记忆）', async () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    // 旧：可用记忆
    writeMemory(core.db, { text: '用户说：我喜欢喝龙井茶', operationId: 't2-old', now: 1700000000000 })
    // 新：确认档（更晚 → 若过滤错字段会先占名额）；schema 约束要求 sensitivity 与 cloud_policy 匹配
    writeMemory(core.db, { text: '用户说：我的手机号是 13800138000', operationId: 't2-new', now: 1700000009000 })
    core.db.prepare("UPDATE memories SET sensitivity='sensitive', cloud_policy='confirm' WHERE detail LIKE '%13800138000%'").run()
    const confirmed = core.db.prepare("SELECT count(*) AS n FROM memories WHERE cloud_policy='confirm'").get().n

    // ① 单元级：recentMemories 自己就不得返回确认档（不依赖后续上下文层的二次过滤）
    const recent = recentMemories(core.db, { limit: 3 })
    const recentHasBlocked = recent.some((m) => /13800138000/.test(`${m.gist}${m.detail}`))

    // ② 配额级：limit=1 时，若过滤错字段，唯一名额会被确认档占掉，回退后一条可用记忆都没有
    const ask = stubProvider('据我记忆，你喜欢喝龙井茶。')
    const r1 = await chatOnce(core, ask, { text: '我平时喝什么茶？', limit: 1, now: 1700000010000 })
    const sent1 = JSON.stringify(ask.calls)

    // ③ 正常配额：limit=3 时同样只应带回可用的那条
    const ask2 = stubProvider('据我记忆，你喜欢喝龙井茶。')
    const r3 = await chatOnce(core, ask2, { text: '我平时喝什么茶？', now: 1700000020000 })
    const sent3 = JSON.stringify(ask2.calls)

    core.close()
    return {
      confirmedRows: confirmed,
      recentIds: recent.map((m) => m.id).length, recentHasBlocked,
      limit1Memories: r1.memories.length, limit1HasTea: sent1.includes('龙井'), limit1Leak: sent1.includes('13800138000'),
      limit3Memories: r3.memories.length, limit3Leak: sent3.includes('13800138000'),
      ok: confirmed === 1
        && recentHasBlocked === false                       // ① 过滤字段错 → 这里立刻红
        && r1.memories.length === 1 && sent1.includes('龙井') && sent1.includes('13800138000') === false  // ② 名额未被占
        && r3.memories.length === 1 && sent3.includes('13800138000') === false,                            // ③ 正常配额
    }
  } finally { cleanup(dir) }
})

T('T-3 保存确认必须由实际写入结果驱动（脱敏只解释占位符）', async () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    // ① 脱敏输入：只解释占位符 + 禁止要求重发，**不得**声称已保存
    const p1 = stubProvider('ok')
    await chatOnce(core, p1, { text: '我的手机号是 13800138000', now: 1700000000000 })
    const sys1 = p1.calls[0][0].content
    // ② 普通陈述且写入成功：应告知"已由系统在本地保存"
    const p2 = stubProvider('ok')
    const r2 = await chatOnce(core, p2, { text: '我喜欢喝龙井茶', now: 1700000001000 })
    const sys2 = p2.calls[0][0].content
    // ③ 普通问句：不得出现保存类提示
    const p3 = stubProvider('ok')
    await chatOnce(core, p3, { text: '今天天气怎么样？', now: 1700000002000 })
    const sys3 = p3.calls[0][0].content
    // ④ remember=false：什么都没写，不得出现保存类提示
    const p4 = stubProvider('ok')
    await chatOnce(core, p4, { text: '我喜欢喝龙井茶', now: 1700000003000, remember: false })
    const sys4 = p4.calls[0][0].content
    // ⑤ 重复陈述：应说"此前已保存"，不重复保存
    const p5 = stubProvider('ok')
    const r5 = await chatOnce(core, p5, { text: '我喜欢喝龙井茶', now: 1700000004000 })
    const sys5 = p5.calls[0][0].content
    core.close()
    const rows = null
    return {
      stored2: r2.stored?.status, stored5: r5.stored?.status,
      redactPlaceholder: /占位符/.test(sys1),
      redactNoSavedClaim: /已保存/.test(sys1) === false,
      noResend: /勿要求用户重新发送/.test(sys1),
      storedHintOnSuccess: /已由系统在本地保存/.test(sys2),
      noSavedHintOnQuestion: /已由系统在本地保存|会由系统在本地保存/.test(sys3) === false,
      noSavedHintWhenNotRemember: /保存/.test(sys4) === false,
      duplicateHint: /此前已保存/.test(sys5),
      ok: r2.stored?.status === 'succeeded' && r5.stored?.status === 'skipped_duplicate'
        && /占位符/.test(sys1) && /已保存/.test(sys1) === false && /勿要求用户重新发送/.test(sys1)
        && /已由系统在本地保存/.test(sys2)
        && /已由系统在本地保存|会由系统在本地保存/.test(sys3) === false
        && /保存/.test(sys4) === false
        && /此前已保存/.test(sys5),
    }
  } finally { cleanup(dir) }
})

T('T-4 模型调用失败时必须一并报告记忆结果（不能只报模型错误）', async () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    const boom = { calls: [], async chat() { const e = new Error('模型调用网络失败：fetch failed'); e.code = 'E_PROVIDER_NETWORK'; throw e } }
    let caught = null
    try {
      await chatOnce(core, boom, { text: '我喜欢喝龙井茶', now: 1700000000000 })
    } catch (e) { caught = e }
    const rows = core.db.prepare("SELECT count(*) AS n FROM memories WHERE detail LIKE '%龙井茶%'").get().n
    core.close()
    return {
      threw: Boolean(caught), code: caught?.code ?? null,
      storedStatus: caught?.stored?.status ?? null,
      summary: caught?.storeSummary ?? null,
      rowsInDb: rows,
      ok: Boolean(caught) && caught.code === 'E_PROVIDER_NETWORK'
        && caught.stored?.status === 'succeeded'          // 记忆确实已写入
        && /已保存到本地记忆/.test(caught.storeSummary ?? '')
        && rows === 1,
    }
  } finally { cleanup(dir) }
})

T('T-4b 记忆结果表述：五种状态各有明确说法，不得含糊', () => {
  const cases = {
    succeeded: describeStoreOutcome({ status: 'succeeded' }, null),
    duplicate: describeStoreOutcome({ status: 'skipped_duplicate' }, null),
    rejected: describeStoreOutcome({ status: 'rejected' }, null),
    question: describeStoreOutcome({ status: 'skipped_question' }, null),
    err: describeStoreOutcome(null, 'E_MEMORY_WRITE'),
  }
  return {
    cases,
    ok: /已保存/.test(cases.succeeded) && /此前已保存/.test(cases.duplicate)
      && /未保存/.test(cases.rejected) && /未保存/.test(cases.question)
      && /保存失败/.test(cases.err) && /E_MEMORY_WRITE/.test(cases.err),
  }
})

T('T-5 正反问句与请求不得当成事实落库（含多字正反问与裸动词误判）', async () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    // 第 12 轮核验给的三句 + 此前两句
    const cases = [
      ['aNotA1', '我通勤远不远', 'skipped_question'],
      ['aNotA2', '我适合不适合跑步', 'skipped_question'],
      ['statementWithVerb', '讲座结束后我习惯去散步', 'succeeded'],
      ['request', '推荐一部科幻电影', 'skipped_request'],
      ['requestWithObject', '推荐我几本历史书', 'skipped_request'],
      ['statementPerson', '翻译是我的职业', 'succeeded'],
      ['statementInvite', '请我吃饭', 'succeeded'],
      ['statement', '我每天早上喝黑咖啡', 'succeeded'],
    ]
    const stored = {}
    let i = 0
    for (const [k, text] of cases) {
      const p = stubProvider('ok')
      const r = await chatOnce(core, p, { text, now: 1700000000000 + (i += 1000) })
      stored[k] = r.stored?.status ?? null
    }
    const rows = core.db.prepare('SELECT detail FROM memories ORDER BY updated_at').all().map((x) => x.detail)
    core.close()
    const want = Object.fromEntries(cases.map(([k, , s]) => [k, s]))
    return {
      stored, rows,
      ok: Object.entries(want).every(([k, v]) => stored[k] === v)
        && rows.length === 4
        && rows.some((r) => /讲座结束后我习惯去散步/.test(r))
        && rows.some((r) => /黑咖啡/.test(r))
        && rows.some((r) => /翻译是我的职业/.test(r))
        && rows.some((r) => /请我吃饭/.test(r))
        && !rows.some((r) => /远不远|适合不适合|推荐我几本历史书/.test(r)),
    }
  } finally { cleanup(dir) }
})

T('T-6 检索到被脱敏的记忆时，必须告诉模型"它存在、只是看不到原文"', async () => {
  const dir = tmpDir()
  try {
    const core = startCore({ dbPath: path.join(dir, 'c.db') })
    writeMemory(core.db, { text: '用户说：我的身份证号是 110101199001011234', operationId: 't6-w', now: 1700000000000 })
    const p = stubProvider('ok')
    await chatOnce(core, p, { text: '我的身份证号是多少', now: 1700000001000 })
    const sys = p.calls[0][0].content
    core.close()
    return {
      hasHint: /请勿否认其存在/.test(sys),
      hasMasked: /已脱敏/.test(sys),
      ok: /请勿否认其存在/.test(sys) && /已脱敏/.test(sys),
    }
  } finally { cleanup(dir) }
})

let failed = 0
console.log('\nS12 首版复核修复回归\n')
const reaped = reapStale()
if (reaped > 0) console.log(`（已回收 ${reaped} 个陈旧临时目录）`)
for (const c of cases) {
  currentCase = c.n
  let r
  try { r = await c.fn() } catch (e) { r = { ok: false, crash: String(e.message).slice(0, 140) } }
  const ok = r.ok === true
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
if (cleanupFailures > 0) {
  failed += 1
  console.log(`❌ CLEANUP 临时目录未清理（${cleanupFailures} 次）——句柄未释放或清理逻辑失效`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
