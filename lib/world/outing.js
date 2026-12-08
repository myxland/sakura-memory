/**
 * 外出（贴吧）数据与审核队列。
 *
 * 所有数据在卡自己的库里；审核开启时只写草稿，不发帖。
 */
import { getMeta, setMeta } from '../db/db.js'

const SETTINGS_KEY = 'outing.settings.v1'

export function ensureOutingTables(db) {
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS outing_items (
      id TEXT PRIMARY KEY,
      site TEXT NOT NULL,
      forum TEXT,
      tid TEXT,
      title TEXT,
      url TEXT,
      author TEXT,
      excerpt TEXT,
      seen_at TEXT NOT NULL
    )`)
    db.exec(`CREATE TABLE IF NOT EXISTS outing_drafts (
      id TEXT PRIMARY KEY,
      item_id TEXT,
      forum TEXT,
      title TEXT,
      source_url TEXT,
      source_excerpt TEXT,
      reply TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT,
      created_at TEXT NOT NULL,
      decided_at TEXT
    )`)
    db.exec('CREATE INDEX IF NOT EXISTS idx_outing_drafts_status ON outing_drafts(status, created_at)')
    return true
  } catch {
    return false
  }
}

export function readOutingSettings(db) {
  try {
    const raw = JSON.parse(getMeta(db, SETTINGS_KEY, '{}') ?? '{}')
    return {
      enabled: raw.enabled === true,
      posting: raw.posting === true,
      review: raw.review !== false, // 默认审核开
      forum: String(raw.forum ?? '大肥鱼吧').slice(0, 40),
      forums: Array.isArray(raw.forums) ? raw.forums.map((x) => String(x).slice(0, 40)).filter(Boolean).slice(0, 10) : [],
      cookie: typeof raw.cookie === 'string' ? raw.cookie : '',
    }
  } catch {
    return { enabled: false, posting: false, review: true, forum: '大肥鱼吧', forums: [], cookie: '' }
  }
}

export function writeOutingSettings(db, patch = {}) {
  const cur = readOutingSettings(db)
  const next = {
    enabled: patch.enabled === undefined ? cur.enabled : patch.enabled === true,
    posting: patch.posting === undefined ? cur.posting : patch.posting === true,
    review: patch.review === undefined ? cur.review : patch.review !== false,
    forum: patch.forum === undefined ? cur.forum : String(patch.forum).slice(0, 40),
    forums: patch.forums === undefined ? cur.forums : (Array.isArray(patch.forums) ? patch.forums : String(patch.forums).split(/[,，;；]/)).map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 10),
    cookie: patch.cookie === undefined ? cur.cookie : String(patch.cookie).slice(0, 4000),
  }
  try {
    setMeta(db, SETTINGS_KEY, JSON.stringify(next))
    return { ok: true, ...next }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

let seq = 0
const nid = (p, t) => `${p}_${Number(t).toString(36)}_${(seq = (seq + 1) % 1000)}`

export function recordItem(db, { site = 'tieba', forum = '', item = {} } = {}) {
  ensureOutingTables(db)
  const now = new Date().toISOString()
  const id = nid('oi', Date.now())
  try {
    db.prepare('INSERT OR REPLACE INTO outing_items(id, site, forum, tid, title, url, author, excerpt, seen_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, site, String(forum), String(item.tid ?? ''), String(item.title ?? '').slice(0, 200), String(item.url ?? ''), String(item.author ?? '').slice(0, 80), String(item.excerpt ?? '').slice(0, 1000), now)
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function listItems(db, { limit = 30 } = {}) {
  ensureOutingTables(db)
  try {
    return db.prepare('SELECT id, site, forum, tid, title, url, author, excerpt, seen_at FROM outing_items ORDER BY seen_at DESC, rowid DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 30)))
  } catch {
    return []
  }
}

export function createDraft(db, { item = {}, reply, note = '' } = {}) {
  ensureOutingTables(db)
  const text = String(reply ?? '').trim()
  if (!text) return { ok: false, reason: 'empty_reply' }
  const now = new Date().toISOString()
  const id = nid('od', Date.now())
  try {
    db.prepare('INSERT INTO outing_drafts(id, item_id, forum, title, source_url, source_excerpt, reply, status, note, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id, String(item.id ?? ''), String(item.forum ?? ''), String(item.title ?? '').slice(0, 200), String(item.url ?? ''), String(item.excerpt ?? '').slice(0, 1000), text.slice(0, 2000), 'pending', String(note ?? '').slice(0, 300), now)
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function listDrafts(db, { status = 'pending', limit = 30 } = {}) {
  ensureOutingTables(db)
  try {
    return db.prepare('SELECT id, item_id, forum, title, source_url, source_excerpt, reply, status, note, created_at, decided_at FROM outing_drafts WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(String(status), Math.max(1, Math.min(100, Number(limit) || 30)))
  } catch {
    return []
  }
}

export function decideDraft(db, { id, status = 'approved', note = '' } = {}) {
  if (!['approved', 'rejected'].includes(status)) return { ok: false, reason: 'invalid_status' }
  ensureOutingTables(db)
  try {
    const now = new Date().toISOString()
    const r = db.prepare('UPDATE outing_drafts SET status = ?, note = ?, decided_at = ? WHERE id = ? AND status = ?').run(status, String(note ?? '').slice(0, 300), now, String(id), 'pending')
    return Number(r.changes) > 0 ? { ok: true, status } : { ok: false, reason: 'not_found_or_decided' }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 多吧轮换：取下一个；没有列表就用主吧名。 */
export function markDraftSent(db, { id, note = '', nowMs } = {}) {
  ensureOutingTables(db)
  try {
    const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
    const r = db.prepare("UPDATE outing_drafts SET status = 'sent', note = ?, decided_at = ? WHERE id = ? AND status = 'approved'").run(String(note ?? '').slice(0, 300), now, String(id))
    return Number(r.changes) > 0 ? { ok: true, status: 'sent' } : { ok: false, reason: 'not_found_or_not_approved' }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function nextForum(db, settings = {}) {
  const list = (settings.forums ?? []).filter(Boolean)
  if (!list.length) return settings.forum || '大肥鱼吧'
  const key = 'outing.forum.rotate'
  let i = 0
  try { i = Number(getMeta(db, key, '0')) || 0 } catch { i = 0 }
  const idx = Math.abs(i) % list.length
  try { setMeta(db, key, String(idx + 1)) } catch { /* ignore */ }
  return list[idx]
}
