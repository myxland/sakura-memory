/**
 * 记忆巩固：每晚小整理 + 每周大整理。
 *
 * 晚间：把同一主题的 3–5 条情景压成一条语义记忆，原情景转 dormant（不删）。
 * 每周：写一条"这段时间"的章节记忆，作为自传骨架。
 * 只做确定性合并，不调用模型；没有可合并的就返回 0。
 */
import { ulid } from '../util/ids.js'
import { getMeta, setMeta } from '../db/db.js'

const NIGHT_KEY = 'memory.consolidate.night'
const WEEK_KEY = 'memory.consolidate.week'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function tokens(text) {
  const s = String(text ?? '').replace(/\s+/g, '')
  const set = new Set()
  for (let i = 0; i + 1 < s.length; i += 1) {
    const t = s.slice(i, i + 2)
    if (/^[\u4e00-\u9fa5]{2}$/.test(t)) set.add(t)
  }
  return set
}

function similarity(a, b) {
  let n = 0
  for (const t of a) if (b.has(t)) n += 1
  return n
}

/**
 * 晚间巩固。
 * @returns {{ok:boolean, groups:number, created:number, dormant:number, reason?:string}}
 */
export function consolidateNightly(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  let last = null
  try { last = JSON.parse(getMeta(db, NIGHT_KEY, 'null') ?? 'null') } catch { last = null }
  if (last && last.day === day) return { ok: true, groups: 0, created: 0, dormant: 0, reason: 'already_done' }

  const rows = db.prepare("SELECT id, gist, occurred_at FROM memories WHERE memory_type = 'episodic' AND lifecycle = 'active' AND gist IS NOT NULL ORDER BY created_at DESC LIMIT 40").all()
  const used = new Set()
  const groups = []
  for (let i = 0; i < rows.length; i += 1) {
    if (used.has(rows[i].id)) continue
    const base = tokens(rows[i].gist)
    const group = [rows[i]]
    for (let j = i + 1; j < rows.length && group.length < 5; j += 1) {
      if (used.has(rows[j].id)) continue
      if (similarity(base, tokens(rows[j].gist)) >= 2) group.push(rows[j])
    }
    if (group.length >= 3) {
      for (const g of group) used.add(g.id)
      groups.push(group)
    }
  }

  let created = 0
  let dormant = 0
  for (const group of groups) {
    const gist = group.map((x) => String(x.gist).slice(0, 40)).join('；').slice(0, 200)
    const id = ulid(now)
    try {
      db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
        id, 'owner', 'user', 'semantic', gist, 'derived', 'inferred', 0.6, 0.6, 'active', 'none', nowIso(now),
      )
      for (const g of group) {
        db.prepare("UPDATE memories SET lifecycle = 'dormant' WHERE id = ?").run(g.id)
        try { db.prepare('INSERT OR IGNORE INTO memory_links(parent_id, child_id, at) VALUES(?,?,?)').run(id, g.id, nowIso(now)) } catch { /* ignore */ }
      }
      created += 1
      dormant += group.length
    } catch {
      /* 单组失败不影响其它组 */
    }
  }
  setMeta(db, NIGHT_KEY, JSON.stringify({ day, at: now, created, dormant }))
  return { ok: true, groups: groups.length, created, dormant }
}

/** 每周章节：把过去 7 天的条数/主题写成一条自传记忆。 */
export function consolidateWeekly(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const week = Math.floor(now / (7 * 24 * 3600 * 1000))
  let last = null
  try { last = JSON.parse(getMeta(db, WEEK_KEY, 'null') ?? 'null') } catch { last = null }
  if (last && last.week === week) return { ok: true, created: 0, reason: 'already_done' }

  const since = new Date(now - 7 * 24 * 3600 * 1000).toISOString()
  const total = Number(db.prepare('SELECT COUNT(*) AS c FROM memories WHERE created_at >= ?').get(since)?.c ?? 0)
  const people = db.prepare('SELECT person_id, COUNT(*) AS c FROM person_memories GROUP BY person_id ORDER BY c DESC LIMIT 3').all()
  const topics = db.prepare("SELECT gist FROM memories WHERE created_at >= ? AND gist IS NOT NULL ORDER BY created_at DESC LIMIT 5").all()
  if (total === 0 && topics.length === 0) {
    setMeta(db, WEEK_KEY, JSON.stringify({ week, at: now, created: 0 }))
    return { ok: true, created: 0, reason: 'nothing_to_write' }
  }
  const bits = [`这周记下了 ${total} 件事`]
  if (topics.length) bits.push('常提到：' + topics.map((t) => String(t.gist).slice(0, 20)).join('、'))
  if (people.length) bits.push('和 ' + people.map((p) => p.person_id).join('、') + ' 都有来往')
  const id = ulid(now)
  try {
    db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, title, gist, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
      id, 'owner', 'user', 'episodic', '这周', bits.join('；').slice(0, 300), 'derived', 'inferred', 0.5, 0.5, 'active', 'none', nowIso(now),
    )
  } catch {
    return { ok: false, created: 0, reason: 'insert_failed' }
  }
  try {
    db.prepare('INSERT INTO self_chapters(id, title, summary, period_start, period_end, created_at) VALUES(?,?,?,?,?,?)').run(
      id + '_c', '这周', bits.join('；').slice(0, 300), new Date(now - 7 * 24 * 3600 * 1000).toISOString(), new Date(now).toISOString(), nowIso(now),
    )
  } catch { /* 章节可选 */ }
  setMeta(db, WEEK_KEY, JSON.stringify({ week, at: now, created: 1 }))
  return { ok: true, created: 1 }
}

/** 这条语义由哪些原条合并而来。 */
export function consolidationRefs(db, parentId) {
  try {
    return db.prepare('SELECT child_id FROM memory_links WHERE parent_id = ?').all(String(parentId)).map((r) => r.child_id)
  } catch {
    return []
  }
}

/** 撤销一次合并：原条恢复 active，删掉语义与链接。 */
export function undoConsolidation(db, parentId) {
  const id = String(parentId ?? '')
  if (!id) return { ok: false, reason: 'missing_id' }
  try {
    const refs = consolidationRefs(db, id)
    const tx = db.transaction ? db.transaction(() => {
      for (const child of refs) db.prepare("UPDATE memories SET lifecycle = 'active' WHERE id = ? AND lifecycle = 'dormant'").run(child)
      db.prepare('DELETE FROM memory_links WHERE parent_id = ?').run(id)
      db.prepare("DELETE FROM memories WHERE id = ? AND memory_type = 'semantic' AND origin = 'derived'").run(id)
    }) : null
    if (tx) tx()
    else {
      for (const child of refs) db.prepare("UPDATE memories SET lifecycle = 'active' WHERE id = ? AND lifecycle = 'dormant'").run(child)
      db.prepare('DELETE FROM memory_links WHERE parent_id = ?').run(id)
      db.prepare("DELETE FROM memories WHERE id = ? AND memory_type = 'semantic' AND origin = 'derived'").run(id)
    }
    return { ok: true, restored: refs.length }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 模型辅助巩固：judge(group) 可拒绝合并或给更准的摘要；失败回落规则。 */
export async function consolidateNightlyWithJudge(db, { judge, nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const rows = db.prepare("SELECT id, gist FROM memories WHERE memory_type = 'episodic' AND lifecycle = 'active' AND gist IS NOT NULL ORDER BY created_at DESC LIMIT 40").all()
  const used = new Set()
  const groups = []
  for (let i = 0; i < rows.length; i += 1) {
    if (used.has(rows[i].id)) continue
    const base = tokens(rows[i].gist)
    const group = [rows[i]]
    for (let j = i + 1; j < rows.length && group.length < 5; j += 1) {
      if (used.has(rows[j].id)) continue
      if (similarity(base, tokens(rows[j].gist)) >= 2) group.push(rows[j])
    }
    if (group.length >= 3) { for (const g of group) used.add(g.id); groups.push(group) }
  }
  let created = 0
  let dormant = 0
  let skipped = 0
  for (const group of groups) {
    let gist = group.map((x) => String(x.gist).slice(0, 40)).join('；').slice(0, 200)
    if (typeof judge === 'function') {
      try {
        const v = await judge(group.map((x) => ({ id: x.id, gist: x.gist })))
        if (v && v.merge === false) { skipped += 1; continue }
        if (v && typeof v.gist === 'string' && v.gist.trim()) gist = v.gist.trim().slice(0, 200)
      } catch { /* 模型失败回落规则 */ }
    }
    const id = ulid(now)
    try {
      db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
        id, 'owner', 'user', 'semantic', gist, 'derived', 'inferred', 0.6, 0.6, 'active', 'none', new Date(now).toISOString(),
      )
      for (const g of group) {
        db.prepare("UPDATE memories SET lifecycle = 'dormant' WHERE id = ?").run(g.id)
        try { db.prepare('INSERT OR IGNORE INTO memory_links(parent_id, child_id, at) VALUES(?,?,?)').run(id, g.id, new Date(now).toISOString()) } catch { /* ignore */ }
      }
      created += 1
      dormant += group.length
    } catch { /* 单组失败 */ }
  }
  return { ok: true, groups: groups.length, created, dormant, skipped }
}
