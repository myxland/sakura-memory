/**
 * 私人动态：她自己的短动态，只给你看，不公开。
 * 内容来自离线生活 + 最近主题，不编重要事实。
 */
import { getMeta, setMeta } from '../db/db.js'
import { lifeSentence } from './life.js'

const KEY = 'feed.v1'

export function listFeed(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function generateFeed(db, { nowMs, name = '', tz = 'Asia/Hong_Kong' } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const life = lifeSentence({ name, nowMs: now, tz })
  let topic = ''
  try {
    const row = db.prepare("SELECT gist FROM memories WHERE lifecycle != 'deleted' AND gist IS NOT NULL ORDER BY created_at DESC LIMIT 1").get()
    topic = row ? String(row.gist).slice(0, 24) : ''
  } catch { topic = '' }
  const text = [life ? '今天' + life + '。' : '', topic ? '又想到：' + topic + '。' : ''].join('') || '今天没什么特别的。'
  const item = { id: 'fd_' + now.toString(36), at: new Date(now).toISOString(), text, private: true }
  const all = listFeed(db)
  all.unshift(item)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 30)))
    return { ok: true, item }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
