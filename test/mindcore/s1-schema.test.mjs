#!/usr/bin/env node
/**
 * S1 专项测试：schema D1–D4
 *   1 operation_keys 存在 + 复合主键 + status CHECK + succeeded 时 result_ref 非空 CHECK
 *   2 operation_keys(status, updated_at) 索引存在
 *   3 memories.extraction_status / evaluation_status 存在，NOT NULL，默认 'unknown'
 *   4 新插入的记忆不得被回填为 'pending'（默认即 unknown）
 *   5 audit_logs.detail 边界：512 字符可插入、513 字符被拒
 * 全部使用内存库，不触碰项目数据。
 */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { openDatabase } from '../../core/mindcore/dal.js'

const SCHEMA = fs.readFileSync('core/schema.sql', 'utf8')
const G = '0'.repeat(64)
const mk = () => { const db = openDatabase(':memory:', { schemaSql: SCHEMA }); return db }

const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })
const tryRun = (db, sql, ...args) => { try { db.prepare(sql).run(...args); return { ok: true } } catch (e) { return { ok: false, err: String(e.message) } } }

T('S1-1 operation_keys 表存在且复合主键生效', () => {
  const db = mk()
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='operation_keys'`).get()
  const hasPk = !!row && /PRIMARY KEY\s*\(\s*scope_type\s*,\s*scope_id\s*,\s*operation_id\s*\)/i.test(row.sql)
  const ins = tryRun(db, `INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,result_ref,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`,
    'global', '__global__', 'op-1', 'pending', null, '2026-11-13T00:00:00Z', '2026-11-13T00:00:00Z')
  const dup = tryRun(db, `INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,result_ref,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`,
    'global', '__global__', 'op-1', 'pending', null, '2026-11-13T00:00:00Z', '2026-11-13T00:00:00Z')
  return { table: !!row, hasPk, firstInsert: ins.ok, duplicateRejected: dup.ok === false, ok: !!row && hasPk && ins.ok && dup.ok === false }
})

T('S1-2 status 仅允许四值', () => {
  const db = mk()
  const bad = tryRun(db, `INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,created_at,updated_at) VALUES ('g','__global__','op-x','unknown','t','t')`)
  const good = ['pending', 'succeeded', 'rejected', 'failed'].map((s) => tryRun(db,
    `INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,result_ref,created_at,updated_at) VALUES ('g','__global__',?,?,?, 't','t')`,
    'op-' + s, s, s === 'succeeded' ? 'm1' : null).ok)
  return { badRejected: bad.ok === false, goodAccepted: good.every(Boolean), ok: bad.ok === false && good.every(Boolean) }
})

T('S1-3 succeeded 时 result_ref 非空（CHECK）', () => {
  const db = mk()
  const nullRef = tryRun(db, `INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,result_ref,created_at,updated_at) VALUES ('g','__global__','op-n','succeeded',NULL,'t','t')`)
  const emptyRef = tryRun(db, `INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,result_ref,created_at,updated_at) VALUES ('g','__global__','op-e','succeeded','','t','t')`)
  return { nullRejected: nullRef.ok === false, emptyRejected: emptyRef.ok === false, ok: nullRef.ok === false && emptyRef.ok === false }
})

T('S1-4 索引 idx_operation_keys_status 存在', () => {
  const db = mk()
  const idx = db.prepare(`SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_operation_keys_status'`).get()
  return { exists: !!idx, ok: !!idx }
})

T('S1-5 memories 新增两列：NOT NULL、默认 unknown', () => {
  const db = mk()
  const cols = db.prepare(`PRAGMA table_info(memories)`).all()
  const ex = cols.find((c) => c.name === 'extraction_status')
  const ev = cols.find((c) => c.name === 'evaluation_status')
  return { hasEx: !!ex, hasEv: !!ev, exNotNull: ex?.notnull === 1, evNotNull: ev?.notnull === 1,
    exDefault: ex?.dflt_value, evDefault: ev?.dflt_value,
    ok: !!ex && !!ev && ex.notnull === 1 && ev.notnull === 1 && /unknown/.test(String(ex.dflt_value)) && /unknown/.test(String(ev.dflt_value)) }
})

T('S1-6 新记忆不得被回填为 pending（默认必须是 unknown）', () => {
  const db = mk()
  const row = { id: 'm1', memory_type: 'semantic', gist: 'g', detail: '', quote: 'q', epistemic_status: 'observed', origin: 'heard',
    confidence: 0.9, importance: 0.7, s_strength: 1, memory_strength: 0.9, r_strength: 0.9, status: 'active',
    sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
    occurred_at: '2026-11-13T00:00:00Z', created_at: '2026-11-13T00:00:00Z', updated_at: '2026-11-13T00:00:00Z' }
  const keys = Object.keys(row)
  tryRun(db, `INSERT INTO memories (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => row[k]))
  const got = db.prepare(`SELECT extraction_status AS ex, evaluation_status AS ev FROM memories WHERE id='m1'`).get()
  return { ex: got?.ex, ev: got?.ev, notPending: got?.ex !== 'pending', ok: got?.ex === 'unknown' && got?.ev === 'unknown' }
})

T('S1-7 detail 边界：512 字符通过、513 字符被拒', () => {
  const db = mk()
  const base = JSON.stringify({ mc_chain: 1, prev_id: null, payload: '' })
  const build = (n) => JSON.stringify({ mc_chain: 1, prev_id: null, payload: 'a'.repeat(n - base.length) })
  const d512 = build(512), d513 = build(513)
  const r512 = tryRun(db, `INSERT INTO audit_logs (at,action,detail,prev_hash,hash) VALUES ('t','mc:probe',?,?,?)`, d512, G, G)
  const r513 = tryRun(db, `INSERT INTO audit_logs (at,action,detail,prev_hash,hash) VALUES ('t','mc:probe',?,?,?)`, d513, G, G)
  return { len512: d512.length, len513: d513.length, insert512: r512.ok, insert513: r513.ok,
    ok: d512.length === 512 && d513.length === 513 && r512.ok === true && r513.ok === false }
})

let failed = 0
console.log('\nS1 专项测试：schema D1–D4\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
