/** v64 记忆索引：只给目录，不塞正文。 */
import { listPersons } from './persons.js'
import { listPromises } from './promises.js'
import { listGoals } from './goals.js'

function parseProfile(p) {
  try { return JSON.parse(p?.profile_json || '{}') } catch { return {} }
}

export function memoryIndexBrief(mind, { maxChars = 300, personLimit = 5, promiseLimit = 2, goalLimit = 2 } = {}) {
  try {
    const db = mind.db
    const count = Number(db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
    const persons = listPersons(db).filter((p) => p.role !== 'owner').slice(0, personLimit).map((p) => {
      const prof = parseProfile(p)
      const rel = String(prof.relation ?? '').trim().slice(0, 18)
      return rel ? `${p.name}（${rel}）` : String(p.name)
    })
    const promises = listPromises(db, { state: 'open', limit: promiseLimit }).map((x) => String(x.text ?? '').slice(0, 28)).filter(Boolean)
    const goals = listGoals(db).filter((g) => !g.done).slice(0, goalLimit).map((g) => String(g.text ?? '').slice(0, 24)).filter(Boolean)
    const bits = []
    bits.push(`记忆 ${count} 条`)
    if (persons.length) bits.push('人：' + persons.join('、'))
    if (promises.length) bits.push('未了：' + promises.join('；'))
    if (goals.length) bits.push('目标：' + goals.join('；'))
    bits.push('要细节用 mind_recall("关键词") 查')
    const text = '【记忆索引】' + bits.join('；')
    if ([...text].length <= maxChars) return text
    return [...text].slice(0, Math.max(0, maxChars - 8)).join('') + '…】'
  } catch {
    return ''
  }
}
