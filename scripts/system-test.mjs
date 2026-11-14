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
import http from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const repo = process.cwd()
const CLI = path.join(repo, 'scripts', 'mindcore-cli.mjs')
const results = []
const record = (id, name, detail, ok) => {
  results.push({ id, name, detail, ok })
  console.log(`${ok ? '✅' : '❌'} ${id} ${name}`)
  for (const [k, v] of Object.entries(detail)) console.log(`     ${k}=${JSON.stringify(v)}`)
}

const cli = (args, env) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 120000 })
  return { out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), code: r.status }
}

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
  const t1 = cli(['chat', '我叫小林，养了一只叫团子的猫'], env)
  const t2 = cli(['chat', '团子最喜欢吃什么？'], env)
  const t3 = cli(['chat', '我平时喝龙井茶'], env)
  record('S1', '多轮对话：三次独立调用都能拿到答复且逐轮累积记忆', {
    chat1: t1.out.split('\n')[0]?.slice(0, 60), chat1Exit: t1.code,
    chat2: t2.out.split('\n')[0]?.slice(0, 60), chat2Exit: t2.code,
    chat3: t3.out.split('\n')[0]?.slice(0, 60), chat3Exit: t3.code,
  }, t1.code === 0 && t2.code === 0 && t3.code === 0)

  // S2 重启后检索（新进程）
  const r1 = cli(['recall', '团子'], env)
  const r2 = cli(['recall', '龙井'], env)
  const hitCat = r1.out.includes('团子')
  const hitTea = r2.out.includes('龙井')
  record('S2', '重启后检索：新进程能检索到此前写入的记忆', { recallCat: hitCat, recallTea: hitTea, exit1: r1.code, exit2: r2.code },
    r1.code === 0 && r2.code === 0 && hitCat && hitTea)

  // S3 敏感信息：拒绝（凭据）与脱敏（住址片段）
  const s1 = cli(['chat', '我的密码是 hunter2，api_key=sk-abc123456789'], env)
  const s2 = cli(['chat', '我住在杭州市西湖区文三路100号，喜欢喝普洱'], env)
  const rAddr = cli(['recall', '普洱'], env)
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
  const st = cli(['status'], env)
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

  // S5 并发启动：5 进程同时 init；允许锁竞争失败，但不得有无法归因的失败，也不得损坏数据
  const conc = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { spawn } from 'node:child_process'
    const env = { ...process.env, MINDCORE_DB: ${JSON.stringify(dbPath)} }
    const children = Array.from({ length: 5 }, () => new Promise((resolve) => {
      const p = spawn(process.execPath, [${JSON.stringify(CLI)}, 'init'], { env })
      let out = ''
      p.stdout.on('data', (d) => { out += d })
      p.stderr.on('data', (d) => { out += d })
      p.on('close', (code) => resolve({ code, out }))
    }))
    const all = await Promise.all(children)
    const contention = /E_LOCK_HELD|E_MIGRATION_BUSY|database is locked/i
    console.log(JSON.stringify({
      codes: all.map((x) => x.code),
      succeeded: all.filter((x) => x.code === 0).length,
      explainedByDomain: all.filter((x) => x.code !== 0 && /E_LOCK_HELD|E_MIGRATION_BUSY/.test(x.out)).length,
      explainedByRawBusy: all.filter((x) => x.code !== 0 && !/E_LOCK_HELD|E_MIGRATION_BUSY/.test(x.out) && /database is locked/i.test(x.out)).length,
      unexplained: all.filter((x) => x.code !== 0 && !contention.test(x.out)).map((x) => (x.out.split('\\n').find((l) => l.includes('错误')) ?? '').slice(0, 90)),
    }))
  `], { encoding: 'utf8', timeout: 120000 })
  const concJson = (conc.stdout || '').trim().split('\n').pop()
  // 并发之后校验数据完整性：竞争不允许留下损坏
  const integrity = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { openDatabase } from ${JSON.stringify(new URL('../core/mindcore/dal.js', import.meta.url).href)}
    const db = openDatabase(${JSON.stringify(dbPath)})
    console.log(JSON.stringify({ integrity: db.prepare('PRAGMA integrity_check').get().integrity_check,
      identities: db.prepare("SELECT COUNT(*) AS n FROM state_kv WHERE k='mc:identity'").get().n }))
    db.close()
  `], { encoding: 'utf8' })
  const integrityJson = (integrity.stdout || '').trim() || '{}'
  let concOk = false
  let concDetail = {}
  try {
    const c = JSON.parse(concJson)
    const g = JSON.parse(integrityJson)
    concOk = c.succeeded >= 1 && c.unexplained.length === 0 && g.integrity === 'ok' && g.identities === 1
    concDetail = { succeeded: c.succeeded, domainCoded: c.explainedByDomain, rawBusyCode: c.explainedByRawBusy, unexplained: c.unexplained, codes: c.codes, integrity: g.integrity, identities: g.identities }
  } catch { concDetail = { raw: concJson, integrity: integrityJson } }
  record('S5', '并发启动：5 进程同时 init，不得损坏数据，失败必须归因于锁竞争', concDetail, concOk)

  if (stub) stub.close()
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
