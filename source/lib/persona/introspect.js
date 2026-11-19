/**
 * 夜间自省：23:00–02:00 收拢一次，一天最多一次。
 *
 * 只从已有的东西里归纳（情绪、看法、习惯、经验数量、课程数量），
 * 不编日记、不写新事实；文本进观测，不直接当记忆写回。
 */
import { getMeta, setMeta } from '../db/db.js'
import { advance, describeLayers, loadEmotion } from './state.js'
import { beliefsBrief } from './beliefs.js'
import { listExperiences, listDispositions } from './experience.js'
import { listHabits } from './drift.js'
import { listLessons, listPersons } from '../self/persons.js'

const KEY = 'introspect.v1'

function dayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function introspectAt(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const h = new Date(now).getHours()
  if (!(h >= 23 || h < 2)) return { ok: false, reason: 'not_night' }
  let last = null
  try { last = JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { last = null }
  const day = dayKey(now)
  if (last && last.day === day) return { ok: false, reason: 'already_done', text: last.text }
  const bits = []
  const emo = describeLayers(advance(loadEmotion(db), now))
  if (emo) bits.push('今天' + emo)
  const bl = beliefsBrief(db)
  if (bl) bits.push(bl.replace('【她的看法】', '她还是觉得：'))
  const ex = listExperiences(db).length
  const dp = listDispositions(db).length
  if (ex || dp) bits.push(`攒下的经验 ${ex} 条、看事的路子 ${dp} 条`)
  const habits = listHabits(db, { limit: 5 })
  if (habits.length) bits.push('还是常在' + habits.map((h) => h.key).slice(0, 3).join('、'))
  const lessons = []
  try { for (const p of listPersons(db).slice(0, 5)) lessons.push(...listLessons(db, p.id, { limit: 2 })) } catch { /* ignore */ }
  if (lessons.length) bits.push('她记得自己说过：' + lessons[0].text.slice(0, 60))
  if (!bits.length) return { ok: false, reason: 'nothing_to_say' }
  const text = bits.join('；') + '。'
  setMeta(db, KEY, JSON.stringify({ day, at: new Date(now).toISOString(), text }))
  return { ok: true, day, text }
}

export function introspectBrief(db) {
  try {
    const last = JSON.parse(getMeta(db, KEY, 'null') ?? 'null')
    return last && last.text ? String(last.text) : ''
  } catch {
    return ''
  }
}
