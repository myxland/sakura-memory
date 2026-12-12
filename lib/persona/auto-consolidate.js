/** P0-1：把聊天抽取的事实/偏好/事件写进人物层，供心智状态增量投影。 */
import { addFact, addEpisode, OWNER_ID } from '../self/persons.js'
import { addPreference } from '../self/preferences.js'
import { getMeta } from '../db/db.js'
import { consolidateMemories } from '../sem/consolidate.js'
import { autoLinkBySource } from '../sem/graph.js'

export function consolidateAutoFacts(mind, { facts = [], personId = '', arcRef = '', nowMs } = {}) {
  const pid = String(personId || getMeta(mind.db, 'last.person', '') || OWNER_ID)
  const ref = String(arcRef || 'chat')
  const out = { ok: true, personId: pid, facts: 0, preferences: 0, episodes: 0, skipped: 0 }
  for (const f of facts ?? []) {
    try {
      if (f?.factKey && f?.value != null) {
        const key = String(f.factKey)
        if (key.startsWith('preference.')) {
          const polarity = key.includes('dislike') ? 'dislike' : key.includes('neutral') ? 'neutral' : 'like'
          const r = addPreference(mind.db, { personId: pid, item: String(f.value).slice(0, 80), polarity, confidence: Number(f.confidence) || 0.6, evidenceRefs: [ref], nowMs })
          if (r.ok) out.preferences += 1
          else out.skipped += 1
        } else {
          const r = addFact(mind.db, { personId: pid, factKey: key, value: String(f.value), quote: f.text ?? null, evidenceRefs: [ref], sensitivity: f.sensitivity ?? 'normal', kek: mind.kek, nowMs })
          if (r.ok) out.facts += 1
          else out.skipped += 1
        }
      }
      if (f?.type === 'episodic' && f?.text) {
        const r = addEpisode(mind.db, { personId: pid, summary: String(f.text).slice(0, 240), refs: [ref], kind: 'chat', nowMs })
        if (r.ok) out.episodes += 1
        else out.skipped += 1
      }
    } catch { out.skipped += 1 }
  }
  if (out.facts || out.preferences || out.episodes) { try { out.merged = consolidateMemories(mind.db, { limit: 80, nowMs, kek: mind.kek }).merged ?? 0 } catch { /* merge must not block chat */ } try { out.links = autoLinkBySource(mind.db, { limit: 80, nowMs }).links ?? 0 } catch { /* link must not block chat */ } }
  return out
}
