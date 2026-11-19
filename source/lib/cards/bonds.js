/**
 * 卡与卡的关系：同盟 / 竞争 / 吃醋 / 普通。
 * 默认按原作给 小樱-知世 同盟；其余可手动设。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'bonds.v1'
const KINDS = ['ally', 'rival', 'crush', 'neutral']
const LABEL = { ally: '同盟', rival: '竞争', crush: '在意', neutral: '普通' }
const pairKey = (a, b) => [String(a), String(b)].sort().join('|')

export function listBonds(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function setBond(db, { a, b, kind = 'neutral', strength = 0.5, nowMs } = {}) {
  if (!a || !b || String(a) === String(b)) return { ok: false, reason: 'bad_pair' }
  if (!KINDS.includes(kind)) return { ok: false, reason: 'bad_kind' }
  const all = listBonds(db)
  const key = pairKey(a, b)
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = { key, a: String(a), b: String(b), kind, strength: Math.max(0, Math.min(1, Number(strength) || 0.5)), at }
  const i = all.findIndex((x) => x.key === key)
  if (i >= 0) all[i] = item
  else all.unshift(item)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 50)))
    return { ok: true, item }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 按卡名给原作默认：小樱-知世 同盟。 */
export function ensureCanonBonds(db, names = [], { nowMs } = {}) {
  const has = (n) => names.some((x) => String(x).includes(n))
  if (has('小樱') && has('知世')) {
    const cur = listBonds(db)
    const key = pairKey('小樱', '知世')
    if (!cur.some((x) => x.key === key)) return setBond(db, { a: '小樱', b: '知世', kind: 'ally', strength: 0.9, nowMs })
  }
  return { ok: true, skipped: true }
}

export function bondsForCard(db, cardName) {
  const n = String(cardName ?? '')
  if (!n) return []
  return listBonds(db).filter((x) => String(x.a).includes(n) || String(x.b).includes(n))
}

/** 注入一行：她怎么看待另一张卡。 */
export function bondBrief(db, cardName) {
  const list = bondsForCard(db, cardName)
  if (!list.length) return ''
  return '【和她人的关系】' + list.slice(0, 3).map((x) => {
    const other = String(x.a).includes(String(cardName)) ? x.b : x.a
    return other + '：' + (LABEL[x.kind] ?? '普通')
  }).join('；')
}

/** 互动让关系变近/变远；没有就建普通关系。 */
export function bumpBond(db, { a, b, delta = 0.02, nowMs } = {}) {
  if (!a || !b || String(a) === String(b)) return { ok: false, reason: 'bad_pair' }
  const cur = bondsForCard(db, a).find((x) => String(x.b).includes(String(b)) || String(x.a).includes(String(b)))
  const base = cur ? Number(cur.strength ?? 0.5) : 0.5
  const strength = Math.round(Math.max(0, Math.min(1, base + Number(delta || 0))) * 1000) / 1000
  return setBond(db, { a, b, kind: cur?.kind ?? 'neutral', strength, nowMs })
}
