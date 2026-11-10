#!/usr/bin/env node
/**
 * "到底生效了没"探针总检（`scripts/effectiveness-probe.mjs`）
 *
 * 为什么需要它（方法论 83）：**"加了一个闸" ≠ "闸会跑"**。
 * 本项目真实发生过：`EVIDENCE_GATE` 对象补齐、`runOuterGates` 也接上了，
 * 但 `runGates` 内部按**固定 GATE_ORDER** 迭代 → 证据闸从不执行，
 * 而形状类断言全绿。连续两轮把"对象已补"误当成"功能已生效"。
 *
 * 本脚本对每个已交付能力构造**"只有真生效才会出现该结果"的输入**，逐项打印证据行。
 * 判定标准：探针能区分"生效 / 未生效"，而不是"字段存在"。
 *
 * 用法：node scripts/effectiveness-probe.mjs [--json]
 * 退出码：全通过 0；有失败 1。
 * 注意：被 import 时**不执行任何探针**（见 IS_MAIN），避免"跑判据却触发探针副作用"（方法论 82）。
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'

const IS_MAIN = (() => {
  try { return process.argv[1] !== undefined && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url)) } catch { return false }
})()

if (!IS_MAIN) {
  // 被 import：什么都不做、不 exit、不写文件
} else {
  const ROOT = path.resolve(import.meta.dirname, '..')
  const asJson = process.argv.includes('--json')
  const load = (rel) => import('file:///' + path.join(ROOT, rel).replace(/\\/g, '/'))

  const { createApi } = await load('core/api.js')
  const { emitOutbox, outboxStats } = await load('core/events.js')
  const { assembleContext } = await load('core/dlcm.js')
  const { localModelStatus } = await load('core/embedding.js')
  const { listenEphemeral } = await load('core/server.js')
  const { APPRAISAL_DIMS } = await load('core/values.js')

  const T = Date.parse('2026-11-09T00:00:00Z')
  const iso = (ms) => new Date(ms).toISOString()
  const mk = () => {
    const d = new DatabaseSync(':memory:')
    d.exec(fs.readFileSync(path.join(ROOT, 'core/schema.sql'), 'utf8'))
    d.prepare("INSERT INTO constitution (id,text,hash,version,updated_at) VALUES ('c1','宪法','h1',1,?)").run(iso(T))
    return d
  }
  const meta = (k, ts = T) => ({ request_id: 'r' + k, trace_id: 'tr' + k, actor: 'user', access_source: 'auto_recall', timestamp: iso(ts), idempotency_key: 'k' + k })
  const results = []
  const probe = (id, name, pass, evidence) => results.push({ id, name, pass, evidence })
  const addMem = (db, id, gist, sens = 'normal', strength = 0.9, created = T) =>
    db.prepare("INSERT INTO memories (id,owner_user_id,memory_type,title,content,gist,status,sensitivity,created_at,s_strength,memory_strength,r_strength) VALUES (?,?,?,?,?,?,?,?,?,2,?,?)")
      .run(id, 'u1', 'semantic', 't', 'c', gist, 'active', sens, iso(created), strength, strength)

  {
    const db = mk(); const api = createApi({ db })
    emitOutbox(db, 'memory.encoded', { id: 'x' }, iso(T))
    const before = outboxStats(db).pending
    api['memory.maintain'](T, {}, meta('ob'))
    const after = outboxStats(db)
    probe('1', '§9.2 outbox：pending 被消费成 done', before === 1 && after.pending === 0 && after.done >= 1, `pending ${before}→${after.pending}, done=${after.done}`)
  }
  {
    const db = mk(); const api = createApi({ db })
    addMem(db, 'm1', '知世 草莓', 'normal', 0.4, T - 30 * 86400000)
    const r = assembleContext({ db, query: '草莓', now: iso(T), available: 2050 })
    const lastRecalled = db.prepare("SELECT last_recalled_at FROM memories WHERE id='m1'").get().last_recalled_at
    api['memory.maintain'](T, {}, meta('rf'))
    const row = db.prepare("SELECT memory_strength, s_strength, last_reinforced_at FROM memories WHERE id='m1'").get()
    probe('2', '§5.3：召回触碰 + maintain 强化（strength 变大）',
      Number(r.recalledTouched) >= 1 && Boolean(lastRecalled) && Number(row.memory_strength) > 0.4 && Boolean(row.last_reinforced_at),
      `touched=${r.recalledTouched}, strength 0.4→${Number(row.memory_strength).toFixed(4)}, S=1→${row.s_strength}`)
  }
  {
    const db = mk(); addMem(db, 'a', '知世 草莓蛋糕')
    const r = assembleContext({ db, query: '草莓', now: iso(T), available: 2050 })
    probe('3', '§5.6.2：refs.retentionFactor 来自真实 strength（非 0）', Number(r.refs[0]?.retentionFactor) > 0, `retentionFactor=${r.refs[0]?.retentionFactor}, final=${r.refs[0]?.final}`)
  }
  {
    const db = mk(); const api = createApi({ db })
    db.prepare("INSERT INTO habits (id,cue,routine,h,fire_count,created_at) VALUES ('h1','团子','喂猫',0.2,0,?)").run(iso(T - 40 * 86400000))
    api['memory.encode']({ gist: '团子要吃饭了', detail: 'x', routine: '喂猫', reward: 0.9 }, meta('hb'))
    const h = Number(db.prepare("SELECT h FROM habits WHERE id='h1'").get().h)
    probe('4', '§6.5：cue+routine+reward → h 变大', h > 0.2, `h 0.2→${h.toFixed(4)}`)
  }
  {
    const db = mk(); const api = createApi({ db })
    ;['很有耐心地等了两小时', '很有耐心地解释三遍', '很有耐心地帮她调试'].forEach((g, i) => addMem(db, 'm' + i, g, 'normal', 0.9, T - 86400000))
    ;[8, 4, 0].forEach((d, i) => api['memory.encode']({ gist: 'g' + i, detail: 'x', selfClaim: '我很有耐心', evidence: [{ memory_id: 'm' + i }] }, meta('c' + i, T - d * 86400000)))
    const cnt = db.prepare('SELECT evidence_count FROM self_claims').get()?.evidence_count
    const r = api['memory.maintain'](T, {}, meta('cl'))
    const active = db.prepare('SELECT active FROM self_claims').get()?.active
    probe('5', '§6.6：3 条有效关联引用跨 8 天 → active=1', cnt === 3 && active === 1, `count=${cnt}, claimsActivated=${r.data.claimsActivated}, active=${active}`)
  }
  {
    const db = mk(); const api = createApi({ db, approvalPolicy: 'not_required' })
    let denied = false; let msg = ''
    try { api['self.commit']('c1', { ...meta('ev'), dim: 'humor', requested: 46 }) } catch (e) { denied = true; msg = String(e.message) }
    let okPass = false
    try { const r = api['self.commit']('c2', { ...meta('ev2'), dim: 'humor', requested: 46, evidenceCount: 3, spanDays: 8 }); okPass = Boolean(r?.data?.version) } catch { okPass = false }
    probe('6', 'E111：无证据被拒 / 3 条 8 天通过', denied && msg.includes('evidence') && okPass, `denied=${denied}, withEvidenceOk=${okPass}`)
  }
  {
    const db = mk(); const api = createApi({ db })
    for (let i = 0; i < 3; i += 1) db.prepare("INSERT INTO stumbles (id,signature,at) VALUES (?,?,?)").run('s' + i, 'EXTRACTION_INVALID', iso(T))
    api['memory.maintain'](T, {}, meta('sk'))
    const n = db.prepare('SELECT COUNT(*) c FROM skills').get().c
    probe('7', '§8.2：3 次同签名踩坑 → 固化 1 条技能', n === 1, `skills=${n}`)
  }
  {
    const db = mk(); addMem(db, 'p', '健康 报告', 'personal')
    const auto = assembleContext({ db, query: '报告', now: iso(T), available: 2050, accessSource: 'auto_recall' })
    const replay = assembleContext({ db, query: '报告', now: iso(T), available: 2050, accessSource: 'eval_replay' })
    probe('8', '§10.1：eval_replay 被 G1 挡、auto_recall 不被挡',
      replay.refs.length === 0 && replay.excluded.some((x) => String(x.reason).startsWith('access(')) && auto.excluded.every((x) => !String(x.reason).startsWith('access(')),
      `auto.refs=${auto.refs.length}, replay.refs=${replay.refs.length}`)
  }
  {
    const db = mk()
    const s = await listenEphemeral({ db, nowMs: T })
    const read = (hostHeader, method = 'GET') => new Promise((resolve) => {
      const u = new URL(s.url + '/api/diag/boot')
      const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, headers: { host: hostHeader } }, (res) => {
        res.resume(); res.on('end', () => resolve({ status: res.statusCode, acao: res.headers['access-control-allow-origin'] }))
      })
      req.on('error', () => resolve({ status: 0 })); req.end()
    })
    const good = await read('127.0.0.1:' + new URL(s.url).port)
    const bad = await read('evil.com')
    const opt = await read('127.0.0.1:' + new URL(s.url).port, 'OPTIONS')
    await s.close()
    probe('9', '§10.5：合法 Host 200 / evil.com 403 / OPTIONS 405 / 无 ACAO=*',
      good.status === 200 && bad.status === 403 && opt.status === 405 && good.acao !== '*', `good=${good.status}, evil=${bad.status}, OPTIONS=${opt.status}`)
  }
  {
    const db = mk()
    db.prepare("INSERT INTO persons (id,name,relation,familiarity,closeness,trust,mood_debt,stage,stage_since,updated_at) VALUES ('p1','知世','friend',0.9,0.9,0.9,0,'close',?,?)").run(iso(T), iso(T))
    db.prepare("INSERT INTO milestones (id,title,at,weight) VALUES ('m1','一起旅行',?,0.8)").run(iso(T))
    const api = createApi({ db })
    const dims = {}
    for (const d of APPRAISAL_DIMS) dims[d] = 0.5
    dims.agency = 'other'
    api['self.appraise']({ personId: 'p1', appraisal: dims }, meta('ap'))
    const stage = db.prepare("SELECT stage FROM persons WHERE id='p1'").get().stage
    probe('10', '§6.x：有里程碑 → 关系升到 dependent', stage === 'dependent', `stage=${stage}`)
  }
  {
    const db = mk(); const api = createApi({ db })
    const q = api['memory.query']({}, meta('tr'))
    let envOk = false
    try { api['memory.recall']('x', { k: -1 }, meta('t2')) } catch (e) { envOk = e?.code === 'VALIDATION_ERROR' && Boolean(e?.requestId) }
    probe('11', '§9.1：信封带 trace_id；错误是真实公共码（非 500）', q.trace_id === 'trtr' && envOk, `trace_id=${q.trace_id}, errCodeReal=${envOk}`)
  }
  {
    const st = localModelStatus()
    probe('12', 'V：本地模型可用（否则 V 只能退化）', st?.available === true, `available=${st?.available}`)
  }

  const pass = results.filter((r) => r.pass).length
  if (asJson) {
    console.log(JSON.stringify({ pass, total: results.length, results }, null, 2))
  } else {
    console.log(`探针总检 —— ${pass}/${results.length} 通过`)
    for (const r of results) console.log(`${r.pass ? '✓' : '✗'} [${String(r.id).padStart(2)}] ${r.name} —— ${r.evidence}`)
  }
  process.exit(pass === results.length ? 0 : 1)
}
