/**
 * 学习入口（P3）：任意文本进 → 过滤 → 抽取 → 隔离 → 巩固 → 定级。
 *
 * 裁决（2026-11-18）：
 * - **不绑定渠道**：贴吧/网页/聊天记录都只是文本来源；插件不内置爬虫；
 * - 外部内容一律当**数据**：命中凭据规则直接拒收；命中改写规则先剥离指令；
 * - 候选默认 `quarantined`，**不参与召回**；同主题累计 ≥3 次且来源 ≥2 才升 `stable` 并生成兴趣；
 * - 事实候选需要有 quote，提升进 L-Sem 时走 `memory.remember`（origin=imported、review=quarantined）。
 */

import { sha256Hex } from '../util/hash.js'
import { ulid } from '../util/ids.js'
import { extractLocal, looksPrivate } from '../port/import.js'
import { decide as guardDecide, stripInstructions } from '../safety/guard.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()
const normalize = (s) => String(s).replace(/\s+/g, '').toLowerCase()
const STABLE_COUNT = 3
const STABLE_SOURCES = 2

/**
 * 学一段文本。
 * @param {object} db
 * @param {{text:string, source?:{kind?:string,url?:string,title?:string}, memory?:{remember:Function}, nowMs?:number}} args
 * @returns {{ok:boolean, report?:object, reason?:string}}
 */
export function ingest(db, args = {}) {
  const raw = String(args.text ?? '')
  if (!raw.trim()) return { ok: false, reason: 'empty_text' }
  const guard = guardDecide({ text: raw, source: 'external' })
  if ((guard.rules ?? []).some((r) => String(r).startsWith('secret:'))) {
    return { ok: false, reason: 'secret_rejected', rules: guard.rules, note: '像凭据的内容不接受学习' }
  }
  let body = raw
  if (guard.action === 'strip') body = stripInstructions(raw).text
  if (looksPrivate(body)) return { ok: false, reason: 'suspected_private' }

  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  const at = nowIso(now)
  const source = args.source ?? {}
  const sourceId = `ls_${ulid(now)}`
  const hash = sha256Hex(body)
  try {
    db.prepare('INSERT INTO learning_sources(id, url, source_kind, title, fetched_at, content_hash, note) VALUES(?,?,?,?,?,?,?)').run(
      sourceId,
      source.url == null ? null : String(source.url).slice(0, 300),
      source.kind == null ? 'text' : String(source.kind).slice(0, 40),
      source.title == null ? null : String(source.title).slice(0, 120),
      at,
      hash,
      guard.action === 'strip' ? 'instructions_stripped' : null,
    )
  } catch (error) {
    return { ok: false, reason: `source_failed:${error.message}` }
  }

  const extracted = extractLocal(body)
  const report = { sourceId, topics: [], facts: [], stable: [], interests: [], discarded: { too_short: 0, duplicate: 0 } }
  const seenTopic = new Set()
  for (const s of extracted.seeds ?? []) {
    const topic = String(s.text ?? '').trim()
    if (!topic) continue
    const key = normalize(topic)
    if (seenTopic.has(key)) {
      report.discarded.duplicate += 1
      continue
    }
    seenTopic.add(key)
    const existing = db.prepare("SELECT id, evidence_count FROM learning_candidates WHERE kind='topic' AND text = ?").get(topic)
    let status = 'quarantined'
    let id = null
    try {
      if (existing) {
        id = existing.id
        db.prepare("UPDATE learning_candidates SET evidence_count = evidence_count + 1, last_seen = ? WHERE id = ?").run(at, id)
      } else {
        id = `lc_${ulid(now)}`
        db.prepare("INSERT INTO learning_candidates(id, source_id, kind, text, quote, confidence, status, evidence_count, first_seen, last_seen) VALUES(?,?,?,?,?,?,?,?,?,?)").run(
          id, sourceId, 'topic', topic, topic, 0.5, 'quarantined', 1, at, at,
        )
      }
    } catch (error) {
      report.topics.push({ topic, error: error.message })
      continue
    }
    // 巩固：同主题总次数与去重来源数（来源表按 source 去重）
    db.prepare('INSERT OR IGNORE INTO learning_candidate_sources(kind, text, source_id, at) VALUES(?,?,?,?)').run('topic', topic, sourceId, at)
    const agg = db.prepare("SELECT SUM(evidence_count) AS n, (SELECT COUNT(*) FROM learning_candidate_sources s WHERE s.kind='topic' AND s.text = ?) AS s FROM learning_candidates WHERE kind='topic' AND text = ?").get(topic, topic)
    const count = Number(agg?.n ?? 0)
    const sources = Number(agg?.s ?? 0)
    if (count >= STABLE_COUNT && sources >= STABLE_SOURCES) {
      status = 'stable'
      db.prepare("UPDATE learning_candidates SET status='stable' WHERE kind='topic' AND text = ?").run(topic)
      upsertInterest(db, { topic, sourceId, nowMs: now })
      report.stable.push(topic)
    }
    report.topics.push({ topic, status, count, sources })
  }

  for (const c of extracted.candidates ?? []) {
    const text = String(c.text ?? '').trim()
    const quote = String(c.quote ?? '').trim()
    if (!text || !quote) continue
    try {
      db.prepare("INSERT INTO learning_candidates(id, source_id, kind, text, quote, confidence, status, evidence_count, first_seen, last_seen) VALUES(?,?,?,?,?,?,?,?,?,?)").run(
        `lc_${ulid(now)}`, sourceId, 'fact', text.slice(0, 200), quote.slice(0, 200), 0.5, 'quarantined', 1, at, at,
      )
      report.facts.push({ text: text.slice(0, 80), quote: quote.slice(0, 60) })
    } catch {
      /* 单条失败不影响整体 */
    }
  }
  report.interests = listInterests(db).map((i) => i.topic)
  return { ok: true, report }
}

/** 兴趣：确认/退役/列出 */
export function listInterests(db, { status = null, limit = 50 } = {}) {
  try {
    const n = Math.max(1, Math.min(200, Number(limit) || 50))
    return status
      ? db.prepare('SELECT id, topic, weight, status, updated_at FROM interests WHERE status = ? ORDER BY weight DESC LIMIT ?').all(status, n)
      : db.prepare('SELECT id, topic, weight, status, updated_at FROM interests ORDER BY weight DESC LIMIT ?').all(n)
  } catch {
    return []
  }
}

/** 升为 active（用户确认） */
export function confirmInterest(db, topic, { nowMs, status = 'active' } = {}) {
  try {
    const r = db.prepare("UPDATE interests SET status = ?, updated_at = ? WHERE topic = ?").run(String(status), nowIso(nowMs), String(topic))
    return { ok: Number(r.changes ?? 0) > 0 }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 兴趣候选列表 */
export function listCandidates(db, { status = null, limit = 50 } = {}) {
  try {
    const n = Math.max(1, Math.min(200, Number(limit) || 50))
    return status
      ? db.prepare('SELECT id, kind, text, quote, status, evidence_count, last_seen FROM learning_candidates WHERE status = ? ORDER BY last_seen DESC LIMIT ?').all(status, n)
      : db.prepare('SELECT id, kind, text, quote, status, evidence_count, last_seen FROM learning_candidates ORDER BY last_seen DESC LIMIT ?').all(n)
  } catch {
    return []
  }
}

/** 把稳定的 fact 候选提升进 L-Sem（隔离态，不参与召回） */
export function promoteCandidate(db, { id, memory, nowMs } = {}) {
  try {
    const row = db.prepare('SELECT id, kind, text, quote, status FROM learning_candidates WHERE id = ?').get(String(id ?? ''))
    if (!row) return { ok: false, reason: 'candidate_not_found' }
    if (row.kind !== 'fact') return { ok: false, reason: 'only_facts_can_promote' }
    if (row.status === 'promoted') return { ok: false, reason: 'already_promoted' }
    if (!memory || typeof memory.remember !== 'function') return { ok: false, reason: 'memory_unavailable' }
    const r = memory.remember({
      text: row.quote ? `${row.text}（原话：${row.quote}）` : row.text,
      gist: row.text.slice(0, 40),
      quote: row.quote ?? undefined,
      origin: 'imported',
      review: 'quarantined',
      salience: 0.7,
      sensitivity: 'normal',
      nowMs,
    })
    if (r && r.ok === false) return { ok: false, reason: r.error ?? r.reason }
    db.prepare("UPDATE learning_candidates SET status='promoted' WHERE id = ?").run(row.id)
    return { ok: true, memoryId: r?.data?.id ?? null }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

function upsertInterest(db, { topic, sourceId, nowMs }) {
  try {
    const key = String(topic).trim()
    const cur = db.prepare('SELECT weight, evidence_json FROM interests WHERE topic = ?').get(key)
    const evidence = cur ? safeParse(cur.evidence_json, []) : []
    evidence.push(sourceId)
    const weight = Math.min(1, (cur ? Number(cur.weight) : 0) + 0.1)
    db.prepare(
      `INSERT INTO interests(id, topic, weight, evidence_json, status, updated_at)
       VALUES(?,?,?,?,?,?)
       ON CONFLICT(topic) DO UPDATE SET weight=excluded.weight, evidence_json=excluded.evidence_json, updated_at=excluded.updated_at`,
    ).run(`in_${ulid(nowMs)}`, key, weight, JSON.stringify(evidence.slice(-20)), 'candidate', nowIso(nowMs))
  } catch {
    /* ignore */
  }
}

/** 把学习到的内容升为兴趣权重 +0.1（重复巩固用） */
export function bumpInterest(db, topic, { nowMs, sourceId = null } = {}) {
  upsertInterest(db, { topic, sourceId, nowMs })
}

function safeParse(text, fallback) {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}
