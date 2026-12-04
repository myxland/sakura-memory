/** v57 人物卡关系同步：把卡里的关系表写进 persons，供注入按人检索。 */
import { resolvePerson, ensureOwner, setPersonProfile, addFact, setPersonAliases, getPerson, listPersons } from '../self/persons.js'
import { roleOf, stageFromText } from '../self/relationship-stage.js'

const SKIP = new Set(['人', '人物', '姓名', '关系'])

export function syncCardPersons(db, { card, cardId = '' } = {}) {
  const relations = card?.relations && typeof card.relations === 'object' ? card.relations : {}
  const owner = ensureOwner(db)
  let linked = 0
  for (const [rawName, rawText] of Object.entries(relations)) {
    const name = String(rawName ?? '').trim()
    const text = String(rawText ?? '').trim()
    if (!name || SKIP.has(name) || !text) continue
    const isOwner = name === '你' || name === '我'
    const person = isOwner
      ? { ok: owner.ok, id: owner.id }
      : resolvePerson(db, name, { role: 'friend', create: true })
    if (!person?.ok || !person.id) continue
    try {
      setPersonProfile(db, person.id, { relation: text, role: roleOf(text), stage: stageFromText(text), sourceCard: String(cardId || card?.id || '') }, { merge: true })
      if (!isOwner) {
        try { const old = (() => { try { return JSON.parse(getPerson(db, person.id)?.aliases_json || '[]') } catch { return [] } })(); setPersonAliases(db, person.id, [...new Set([...old, name])], { nowMs: Date.now() }) } catch { /* alias optional */ }
        const existing = (getPerson(db, person.id)?.facts ?? []).find((f) => f.fact_key === '关系' && f.value === text)
        if (!existing) addFact(db, { personId: person.id, factKey: '关系', value: text, quote: null })
      }
      linked += 1
    } catch { /* 单条关系失败不阻断其他关系 */ }
  }
  return { ok: true, linked, persons: listPersons(db).length }
}
