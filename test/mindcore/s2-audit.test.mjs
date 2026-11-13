#!/usr/bin/env node
/** S2 专项测试：审计链（哈希链 / 五值 reason / 四桶 / detail 上限） */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { openDatabase } from '../../core/mindcore/dal.js'
import { append, verify, buildDetail, selfHash, classify, GENESIS_HASH, DETAIL_MAX, REASONS } from '../../core/mindcore/audit.js'

const SCHEMA = fs.readFileSync('core/schema.sql', 'utf8')
const mk = () => { const db = openDatabase(':memory:', { schemaSql: SCHEMA }); return db }
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

T('S2-1 追加三条后校验通过，四桶全零', () => {
  const db = mk()
  append(db, { action: 'a1', payload: 'p1' })
  append(db, { action: 'a2', payload: 'p2' })
  append(db, { action: 'a3', payload: 'p3' })
  const r = verify(db)
  return { ok_: r.ok, reason: r.reason, ...r.buckets,
    ok: r.ok === true && Object.values(r.buckets).every((v) => v === 0) }
})

T('S2-2 篡改中间行 detail → self_hash_mismatch', () => {
  const db = mk()
  append(db, { action: 'a1' }); append(db, { action: 'a2' }); append(db, { action: 'a3' })
  const mid = db.prepare(`SELECT id FROM audit_logs ORDER BY rowid ASC LIMIT 1 OFFSET 1`).get()
  db.prepare(`UPDATE audit_logs SET detail = ? WHERE id = ?`).run('{"mc_chain":1,"prev_id":null,"payload":"x"}', mid.id)
  const r = verify(db)
  return { reason: r.reason, brokenAt: r.brokenAt, ok: r.ok === false && r.reason === 'self_hash_mismatch' && r.brokenAt === mid.id }
})

T('S2-3 删除中间行 → missing_predecessor', () => {
  const db = mk()
  append(db, { action: 'a1' }); append(db, { action: 'a2' }); append(db, { action: 'a3' })
  const mid = db.prepare(`SELECT id FROM audit_logs ORDER BY rowid ASC LIMIT 1 OFFSET 1`).get()
  db.prepare(`DELETE FROM audit_logs WHERE id = ?`).run(mid.id)
  const r = verify(db)
  return { reason: r.reason, ok: r.ok === false && r.reason === 'missing_predecessor' }
})

T('S2-4 重排两行 → not_adjacent', () => {
  const db = mk()
  append(db, { action: 'a1' }); append(db, { action: 'a2' }); append(db, { action: 'a3' })
  const rows = db.prepare(`SELECT id, detail, prev_hash, hash FROM audit_logs ORDER BY rowid ASC`).all()
  // 交换第一、二行的 detail/prev_hash/hash（模拟重排）
  db.prepare(`UPDATE audit_logs SET detail=?, prev_hash=?, hash=? WHERE id=?`).run(rows[1].detail, rows[1].prev_hash, rows[1].hash, rows[0].id)
  db.prepare(`UPDATE audit_logs SET detail=?, prev_hash=?, hash=? WHERE id=?`).run(rows[0].detail, rows[0].prev_hash, rows[0].hash, rows[1].id)
  const r = verify(db)
  return { reason: r.reason, ok: r.ok === false && ['not_adjacent', 'prev_hash_mismatch', 'missing_predecessor'].includes(r.reason) }
})

T('S2-5 末尾插入伪造 genesis → extra_genesis', () => {
  const db = mk()
  append(db, { action: 'a1' }); append(db, { action: 'a2' })
  const detail = buildDetail({ prevId: null, payload: 'forged' })
  db.prepare(`INSERT INTO audit_logs (at, action, detail, prev_hash, hash) VALUES (?,?,?,?,?)`)
    .run('t', 'forged', detail, GENESIS_HASH, selfHash(GENESIS_HASH, 'forged', detail))
  const r = verify(db)
  return { reason: r.reason, ok: r.ok === false && r.reason === 'extra_genesis' }
})

T('S2-6 四桶统计：legacy / null / unparsable / invalid-marker', () => {
  const db = mk()
  append(db, { action: 'a1' })
  const ins = (detail) => db.prepare(`INSERT INTO audit_logs (at, action, detail, prev_hash, hash) VALUES (?,?,?,?,?)`).run('t', 'x', detail, GENESIS_HASH, GENESIS_HASH)
  ins('{"action":"legacy-no-marker"}')          // legacy
  ins(null)                                      // null
  ins('not json at all')                         // unparsable
  ins('{"mc_chain":2,"prev_id":null}')           // invalid-marker
  const r = verify(db)
  return { ...r.buckets, ok: r.buckets.legacyRecordCount === 1 && r.buckets.nullDetailCount === 1 && r.buckets.unparsableCount === 1 && r.buckets.invalidMarkerCount === 1 }
})

T('S2-7 双上限：detail ≤512 字符 且 payload ≤380 字节，按更严格者拒绝（不截断）', () => {
  // C-1 裁决后：ASCII 的约束来自 380 字节 payload 上限；中文受 512 字符约束
  const grow = (ch) => {
    const probeAll = []
    let maxOk = -1, maxDetail = null
    for (let n = 0; n <= 600; n += 1) {
      const probe = mk()
      append(probe, { action: 'seed' })
      try {
        const r = append(probe, { action: 'grow', payload: ch.repeat(n) })
        maxOk = n; maxDetail = r.detail.length
      } catch (e) { probeAll.push(e.code); break }
    }
    const over = mk()
    append(over, { action: 'seed' })
    let threw = null
    try { append(over, { action: 'grow', payload: ch.repeat(maxOk + 1) }) } catch (e) { threw = e.code }
    return { maxOk, maxDetail, threw, firstErr: probeAll[0] }
  }
  const ascii = grow('a')
  const cjk = grow('中')
  // ASCII：380 字节上限先命中；中文：每字 3 字节，仍由字节上限约束
  const asciiRejectsByBytes = ascii.threw === 'E_AUDIT_PAYLOAD_TOO_LARGE'
  const detailWithinLimit = ascii.maxDetail <= DETAIL_MAX && cjk.maxDetail <= DETAIL_MAX
  return { asciiMaxPayload: ascii.maxOk, asciiDetail: ascii.maxDetail, asciiThrew: ascii.threw,
    cjkMaxPayload: cjk.maxOk, cjkDetail: cjk.maxDetail, cjkThrew: cjk.threw,
    ok: asciiRejectsByBytes && detailWithinLimit && ascii.maxOk === 378 && cjk.maxOk === 126 }
})

T('S2-8 reason 五值常量与 classify 分类正确', () => {
  const kinds = ['{"mc_chain":1,"prev_id":null,"payload":""}', '{"a":1}', null, 'oops', '{"mc_chain":9}'].map((d) => classify(d).kind)
  const want = ['chain', 'legacy', 'null', 'unparsable', 'invalid-marker']
  return { kinds, want, reasons: REASONS.length, ok: JSON.stringify(kinds) === JSON.stringify(want) && REASONS.length === 5 }
})

let failed = 0
console.log('\nS2 专项测试：审计链\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
