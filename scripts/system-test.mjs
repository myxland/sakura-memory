#!/usr/bin/env node
/**
 * 系统级功能测试（离线/在线两用）
 *
 * 覆盖裁决点名的场景：
 *   S1 多轮对话（同一进程多轮，记忆逐步累积）
 *   S2 重启后检索（进程退出 → 新进程检索到并用于回复）
 *   S3 敏感信息：脱敏（片段）与拒绝（凭据类不落库）
 *   S4 失败恢复：pending 逾期后在取锁后被恢复为 failed(crash_recovery)
 *   S5 并发启动：多进程同时启动只允许一个写入者
 *
 * 用法：
 *   node scripts/system-test.mjs            # 无密钥 → S1/S2 用本地 OpenAI 兼容端点（本地桩服务）
 *   MINDCORE_API_KEY=… node scripts/system-test.mjs   # 有密钥 → 直接对真实厂商
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { classifyContention, replyOf } from './lib/system-test-lib.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const CLI = path.join(repo, 'scripts', 'mindcore-cli.mjs')
const results = []
const record = (id, name, detail, ok) => {
  results.push({ id, name, detail, ok })
  console.log(`${ok ? '✅' : '❌'} ${id} ${name}`)
  for (const [k, v] of Object.entries(detail)) console.log(`     ${k}=${JSON.stringify(v)}`)
}

const cli = (args, env) => new Promise((resolve) => {
  const p = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } })
  let out = ''
  p.stdout.on('data', (d) => { out += d })
  p.stderr.on('data', (d) => { out += d })
  p.on('close', (code) => resolve({ out: out.trim(), code }))
})

/** 本地 OpenAI 兼容桩（无密钥时用） */
function startStub() {
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      let sys = ''
      try { sys = JSON.parse(body).messages?.find((m) => m.role === 'system')?.content ?? '' } catch { /* ignore */ }
      server.lastSystem = sys
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ model: 'stub', choices: [{ message: { content: `STUB:${(sys.match(/相关记忆：\n([\s\S]*)$/) ?? [])[1]?.trim() ?? ''}` } }] }))
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

const realKey = process.env.MINDCORE_API_KEY || process.env.OPENAI_API_KEY || ''
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-sys-'))

async function main() {
  let env = { MINDCORE_DB: path.join(tmp, 'a.db') }
  let stub = null
  if (realKey) {
    env = { ...env, MINDCORE_TIMEOUT_MS: '60000' }
    console.log('模式：真实厂商（deepseek-flash）')
  } else {
    stub = await startStub()
    env = { ...env, MINDCORE_API_KEY: 'stub-key', MINDCORE_BASE_URL: `http://127.0.0.1:${stub.address().port}/v1`, MINDCORE_MODEL: 'stub' }
    console.log('模式：本地 OpenAI 兼容桩（未配置密钥）')
  }

  // S1 多轮对话
  const t1 = await cli(['chat', '我叫小林，养了一只叫团子的猫'], env)
  const t2 = await cli(['chat', '团子最喜欢吃什么？'], env)
  const t3 = await cli(['chat', '我平时喝龙井茶'], env)
  // D-5：证据必须取到真正的答复行；stdout 首行可能是 Node 的 ExperimentalWarning
  const reply = (out) => replyOf(out).text
  record('S1', '多轮对话：三次独立调用都能拿到答复且逐轮累积记忆', {
    chat1: reply(t1.out), chat1Exit: t1.code,
    chat2: reply(t2.out), chat2Exit: t2.code,
    chat3: reply(t3.out), chat3Exit: t3.code,
  }, t1.code === 0 && t2.code === 0 && t3.code === 0 && [t1, t2, t3].every((x) => replyOf(x.out).isReply))

  // S2 重启后检索（新进程）
  const r1 = await cli(['recall', '团子'], env)
  const r2 = await cli(['recall', '龙井'], env)
  const hitCat = r1.out.includes('团子')
  const hitTea = r2.out.includes('龙井')
  record('S2', '重启后检索：新进程能检索到此前写入的记忆', { recallCat: hitCat, recallTea: hitTea, exit1: r1.code, exit2: r2.code },
    r1.code === 0 && r2.code === 0 && hitCat && hitTea)

  // S3 敏感信息：拒绝（凭据）与脱敏（住址片段）
  const s1 = await cli(['chat', '我的密码是 hunter2，api_key=sk-abc123456789'], env)
  const s2 = await cli(['chat', '我住在杭州市西湖区文三路100号，喜欢喝普洱'], env)
  const rAddr = await cli(['recall', '普洱'], env)
  const leaked = /hunter2|sk-abc123456789/.test(rAddr.out)
  const addrRedacted = rAddr.out.includes('已脱敏')
  const keptFact = rAddr.out.includes('普洱')
  record('S3', '敏感信息：凭据类不落库/不外泄；住址片段被遮盖而事实保留', {
    credentialChatExit: s1.code, addressChatExit: s2.code,
    recallHasSecret: leaked, recallHasRedacted: addrRedacted, recallKeepsFact: keptFact,
    recallSnippet: rAddr.out.slice(0, 200),
  }, !leaked && addrRedacted && keptFact)

  // S4 失败恢复：制造逾期 pending，重启后在取锁后被恢复
  const dbPath = env.MINDCORE_DB
  const seed = `
    import { openDatabase } from ${JSON.stringify(new URL('../core/mindcore/dal.js', import.meta.url).href)}
    const db = openDatabase(${JSON.stringify(dbPath)})
    db.prepare("INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,created_at,updated_at) VALUES ('global','__global__','sys-stale','pending','2020-01-01T00:00:00Z','2020-01-01T00:00:00Z')").run()
    db.close()
  `
  spawnSync(process.execPath, ['--input-type=module', '-e', seed], { encoding: 'utf8' })
  const st = await cli(['status'], env)
  const readOp = `
    import { openDatabase } from ${JSON.stringify(new URL('../core/mindcore/dal.js', import.meta.url).href)}
    const db = openDatabase(${JSON.stringify(dbPath)})
    const r = db.prepare("SELECT status,error_code FROM operation_keys WHERE operation_id='sys-stale'").get()
    console.log(JSON.stringify(r)); db.close()
  `
  const after = spawnSync(process.execPath, ['--input-type=module', '-e', readOp], { encoding: 'utf8' })
  const opRow = (after.stdout || '').trim()
  record('S4', '失败恢复：逾期 pending 在取得锁后被判 failed(crash_recovery)', { statusExit: st.code, opRow },
    st.code === 0 && opRow.includes('crash_recovery'))

  // S5 并发启动：用**全新库**（触发并发迁移），并区分"互斥生效"与"都成功"
  const concDb = path.join(tmp, 'conc.db')
  const conc = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { spawn } from 'node:child_process'
    import { classifyContention } from ${JSON.stringify(new URL('./lib/system-test-lib.mjs', import.meta.url).href)}
    const env = { ...process.env, MINDCORE_DB: ${JSON.stringify(concDb)} }
    const children = Array.from({ length: 5 }, () => new Promise((resolve) => {
      const p = spawn(process.execPath, [${JSON.stringify(CLI)}, 'init'], { env })
      let out = ''
      p.stdout.on('data', (d) => { out += d })
      p.stderr.on('data', (d) => { out += d })
      p.on('close', (code) => resolve({ code, out }))
    }))
    const all = await Promise.all(children)
    // D-4：域码名单必须与实现一致（E_DB_BUSY / E_LOCK_HELD / E_TX_BUSY_BUDGET）。
    // E_SCHEMA_BUSY 已删除，E_MIGRATION_BUSY 从未存在——留着会把合法域码误判成裸 busy。
    console.log(JSON.stringify({
      codes: all.map((x) => x.code),
      succeeded: all.filter((x) => x.code === 0).length,
      domainCoded: all.filter((x) => x.code !== 0 && classifyContention(x.out).domainCoded).length,
      rawBusy: all.filter((x) => x.code !== 0 && classifyContention(x.out).rawBusy).length,
      unexplained: all.filter((x) => x.code !== 0 && classifyContention(x.out).unexplained).map((x) => (x.out.split('\\n').find((l) => l.includes('错误')) ?? '').slice(0, 90)),
    }))
  `], { encoding: 'utf8', timeout: 120000 })
  const concJson = (conc.stdout || '').trim().split('\n').pop()
  const integrity = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { openDatabase } from ${JSON.stringify(new URL('../core/mindcore/dal.js', import.meta.url).href)}
    const db = openDatabase(${JSON.stringify(concDb)})
    console.log(JSON.stringify({ integrity: db.prepare('PRAGMA integrity_check').get().integrity_check,
      identities: db.prepare("SELECT COUNT(*) AS n FROM state_kv WHERE k='mc:identity'").get().n,
      version: db.prepare('PRAGMA user_version').get().user_version }))
    db.close()
  `], { encoding: 'utf8' })
  const integrityJson = (integrity.stdout || '').trim() || '{}'
  let concOk = false
  let concDetail = {}
  try {
    const c = JSON.parse(concJson)
    const g = JSON.parse(integrityJson)
    // 断言：无人被无法解释地拒绝；5 个结果全部可解释；库完好且已迁移到 v1
    concOk = c.unexplained.length === 0 && c.rawBusy === 0 && c.succeeded + c.domainCoded === 5
      && g.integrity === 'ok' && g.identities === 1 && g.version === 1
    concDetail = {
      succeeded: c.succeeded, domainCoded: c.domainCoded, rawBusyCode: c.rawBusy,
      unexplained: c.unexplained, codes: c.codes, integrity: g.integrity, identities: g.identities, version: g.version,
    }
  } catch { concDetail = { raw: concJson, integrity: integrityJson } }
  record('S5', '并发启动（全新库触发并发迁移）：无无法解释的失败，库完好且迁移到 v1', concDetail, concOk)

  if (stub) stub.close()

  // S6 WAL 备份恢复：旧库在 WAL 模式、有已提交帧尚未 checkpoint 时迁移，备份必须含数据
  {
    const walDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-wal-'))
    const walDb = path.join(walDir, 'w.db')
    const mk = `
      import { DatabaseSync } from 'node:sqlite'
      import fs from 'node:fs'
      const d = new DatabaseSync(${JSON.stringify(walDb)})
      d.exec('PRAGMA journal_mode=WAL')
      d.exec('PRAGMA wal_autocheckpoint=0')
      d.exec(fs.readFileSync(${JSON.stringify(path.join(repo, 'core', 'schema.sql'))}, 'utf8'))
      for (const col of ['operation_id','extraction_status','evaluation_status']) {
        try { d.exec('ALTER TABLE memories DROP COLUMN ' + col) } catch {}
      }
      d.exec("INSERT INTO memories (id,memory_type,gist,detail,status,epistemic_status,origin,confidence,importance,s_strength,memory_strength,r_strength,access_count,sensitivity,created_at,updated_at,occurred_at) VALUES ('w1','semantic','旧数据','旧数据','active','observed','heard',0.8,0.6,1,1,1,0,'normal','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')")
      d.exec('PRAGMA user_version = 0')
      process.exit(0)   // 故意不 close：让已提交帧留在 -wal
    `
    spawnSync(process.execPath, ['--input-type=module', '-e', mk], { encoding: 'utf8' })
    const walFiles = fs.readdirSync(walDir)
    const prep = await import('../core/mindcore/runtime.js')
    let info = null
    let err = null
    try {
      const r = prep.prepareDatabase({ dbPath: walDb })
      r.db.close()
      const bak = prep.validateSchema ? null : null
      const openDb = (await import('../core/mindcore/dal.js')).openDatabase
      const b = openDb(r.backupPath)
      info = { backupBytes: fs.statSync(r.backupPath).size, backupRows: b.prepare('SELECT COUNT(*) AS n FROM memories').get().n }
      b.close()
    } catch (e) { err = `${e.code ?? ''} ${String(e.message).slice(0, 80)}` }
    record('S6', 'WAL 未 checkpoint 的旧库：迁移备份必须含已提交数据', {
      walFiles, ...(info ?? { err }), ok: Boolean(info && info.backupRows === 1),
    }, Boolean(info && info.backupRows === 1))
    fs.rmSync(walDir, { recursive: true, force: true })
  }

  // S7 审计篡改检测
  {
    const tamperDb = path.join(tmp, 'tamper.db')
    const seed = `
      import { startCore } from ${JSON.stringify(new URL('../core/mindcore/runtime.js', import.meta.url).href)}
      import { writeMemory } from ${JSON.stringify(new URL('../core/mindcore/memory.js', import.meta.url).href)}
      import * as audit from ${JSON.stringify(new URL('../core/mindcore/audit.js', import.meta.url).href)}
      const core = startCore({ dbPath: ${JSON.stringify(tamperDb)} })
      writeMemory(core.db, { text: '审计篡改测试的记忆内容', operationId: 't1' })
      const before = audit.verify(core.db).ok
      core.db.prepare("UPDATE audit_logs SET detail = detail || ' ' WHERE id = (SELECT MIN(id) FROM audit_logs)").run()
      const after = audit.verify(core.db)
      console.log(JSON.stringify({ before, afterOk: after.ok, reason: after.reason }))
      core.close()
    `
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', seed], { encoding: 'utf8' })
    let parsed = null
    try { parsed = JSON.parse((r.stdout || '').trim().split('\n').pop()) } catch { /* ignore */ }
    record('S7', '审计篡改：事后修改 detail 必须被 verify 检出', { result: parsed },
      Boolean(parsed && parsed.before === true && parsed.afterOk === false))
  }

  // S8 Provider 异常矩阵
  {
    const { createProvider } = await import('../core/mindcore/provider.js')
    const cases = {}
    const mk = (opts) => createProvider({ apiKey: 'synthetic', ...opts })
    try { await mk({ apiKey: '' }).chat({ messages: [{ role: 'user', content: 'x' }] }) } catch (e) { cases.noKey = e.code }
    try { await mk({ fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'no' }) }).chat({ messages: [{ role: 'user', content: 'x' }] }) } catch (e) { cases.http401 = e.code }
    try { await mk({ fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [] }) }) }).chat({ messages: [{ role: 'user', content: 'x' }] }) } catch (e) { cases.badShape = e.code }
    try { await mk({ timeoutMs: 30, fetchImpl: () => new Promise(() => {}) }).chat({ messages: [{ role: 'user', content: 'x' }] }) } catch (e) { cases.timeout = e.code }
    try { await mk({ timeoutMs: 30, fetchImpl: async () => ({ ok: true, json: () => new Promise(() => {}) }) }).chat({ messages: [{ role: 'user', content: 'x' }] }) } catch (e) { cases.bodyHang = e.code }
    record('S8', 'Provider 异常矩阵：五类错误都必须可判别', cases,
      cases.noKey === 'E_PROVIDER_NO_KEY' && cases.http401 === 'E_PROVIDER_HTTP' && cases.badShape === 'E_PROVIDER_BAD_RESPONSE'
      && cases.timeout === 'E_PROVIDER_TIMEOUT' && cases.bodyHang === 'E_PROVIDER_TIMEOUT')
  }

  const pass = results.filter((r) => r.ok).length
  console.log(`\n系统测试合计 ${results.length}：通过 ${pass} / 未通过 ${results.length - pass}`)

  // 写记录
  const lines = ['# Mind Core 首版 · 系统级测试记录', '', `**模式**：${realKey ? '真实厂商 deepseek-flash' : '本地 OpenAI 兼容桩'}`, `**执行时间**：${new Date().toISOString()}`, '']
  lines.push(`**结果**：${pass} / ${results.length} 通过`, '')
  for (const r of results) {
    lines.push(`## ${r.id} ${r.name} → ${r.ok ? '通过' : '未通过'}`, '')
    for (const [k, v] of Object.entries(r.detail)) lines.push(`- \`${k}\` = \`${String(JSON.stringify(v)).slice(0, 400)}\``)
    lines.push('')
  }
  lines.push('## 覆盖边界（未覆盖项）')
  lines.push('')
  lines.push('- S5 覆盖的是并发启动/迁移（`init`），不是长期并发写入者；长事务与写压力未测。')
  lines.push('- 未覆盖：写事务执行中强杀（WAL 回滚行为）、审计链历史/断链兼容、非 Windows 平台 boot id、`core/` 既有 2A+ 代码。')
  lines.push('- 脱敏是片段规则匹配：未命中已知格式的隐私内容仍可能未被遮盖，不能据此认定任意隐私内容均可识别。')
  lines.push('- 敏感度识别是启发式：可能漏判（未遮盖）或过度脱敏（把普通内容判为 personal）。')
  lines.push('- F-5（chat 级拒绝不写幂等行）、F-6（`validateSchema` 覆盖窄）为已知遗留，本次未修。')
  lines.push('')
  fs.writeFileSync(path.join(repo, 'docs', 'mindcore-v1-系统测试记录.md'), lines.join('\n'), 'utf8')
  fs.rmSync(tmp, { recursive: true, force: true })
  process.exit(pass === results.length ? 0 : 1)
}

main()
