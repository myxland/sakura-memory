/** MS-04：回合级状态选择器；只选 0–2 个状态 + 0–2 段情节，并输出理由。 */
import { listMentalStates } from './mental-state.js'
import { compactText } from '../sem/compress.js'

const SCENE_PRIORITY = {
  comfort: ['user.current_needs', 'relationship.trust', 'shared.significant_events', 'user.sensitivities'],
  conflict: ['relationship.conflicts', 'character.principles', 'user.sensitivities', 'relationship.trust'],
  work: ['user.current_needs', 'relationship.commitments', 'character.principles'],
  group: ['group.roles', 'group.shared_events', 'group.open_loops', 'group.commitments', 'group.rules', 'user.preferences'],
  private: ['user.preferences', 'shared.open_loops', 'relationship.trust', 'shared.significant_events'],
}

const DEFAULT_PRIORITY = ['user.current_needs', 'relationship.trust', 'relationship.commitments', 'shared.open_loops', 'user.preferences']

function bigrams(s) {
  const t = String(s ?? '')
  const out = new Set()
  for (let i = 0; i < t.length - 1; i += 1) out.add(t.slice(i, i + 2))
  return out
}
function sim(a, b) {
  const A = bigrams(a); const B = bigrams(b)
  if (!A.size || !B.size) return 0
  let hit = 0
  for (const x of A) if (B.has(x)) hit += 1
  return hit / Math.max(A.size, B.size)
}

function canSee(state, { audience = 'owner', roomId = '' } = {}) {
  if (state.visibility === 'owner') return audience === 'owner'
  if (state.visibility === 'group') return Boolean(roomId)
  return true
}

export function selectMentalState({ db, query = '', scene = 'private', personId = null, roomId = '', audience = 'owner', nowMs, budget = {} } = {}) {
  const maxStates = Math.max(0, Math.min(4, Number(budget.states ?? 2) || 2))
  const maxChars = Math.max(80, Math.min(2000, Number(budget.chars ?? 800) || 800))
  const maxEpisodes = Math.max(0, Math.min(4, Number(budget.episodes ?? 2) || 2))
  const priority = SCENE_PRIORITY[String(scene)] ?? DEFAULT_PRIORITY
  const states = listMentalStates(db, { nowMs }).filter((s) => (s.subjectId === null || s.subjectId === personId || (roomId && s.subjectId === roomId)) && canSee(s, { audience, roomId }))
  const scored = states.map((s) => {
    const rank = priority.indexOf(s.slotKey)
    const sceneScore = rank >= 0 ? (priority.length - rank) / priority.length : 0
    const text = s.summary + ' ' + JSON.stringify(s.value ?? '')
    const qScore = query ? sim(query, text) : 0
    const score = sceneScore * 0.45 + qScore * 0.4 + Math.min(1, s.confidence) * 0.1 + (s.epistemic === 'observed' ? 0.05 : 0)
    return { ...s, score: Number(score.toFixed(4)), reason: rank >= 0 ? '场景优先：' + s.slotKey : qScore > 0 ? '与当前话语相关' : '高置信状态' }
  }).sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
  const usable = scored.filter((s) => s.score >= 0.2)
  const selected = []
  let usedChars = 0
  for (const s of usable) {
    if (selected.length >= maxStates) break
    const cost = String(s.summary ?? '').length
    if (selected.length && usedChars + cost > maxChars) continue
    selected.push(s); usedChars += cost
  }
  const charDropped = usable.filter((s) => !selected.includes(s)).map((s) => ({ id: s.id, slotKey: s.slotKey, reason: 'char_budget' }))
  const dropped = scored.slice(maxStates).slice(0, 8).map((s) => ({ id: s.id, slotKey: s.slotKey, reason: 'budget' }))

  const episodes = []
  if (maxEpisodes > 0) {
    let rows = []
    try { rows = personId ? db.prepare('SELECT * FROM person_episodes WHERE person_id = ? ORDER BY at DESC LIMIT 30').all(personId) : [] } catch { rows = [] }
    episodes.push(...rows.map((r) => { const score = Number((query ? sim(query, r.summary) : 0.3).toFixed(4)); return { ref: 'episode:' + r.id, text: String(r.summary ?? '').slice(0, 240), at: r.at, score, role: score >= 0.35 ? 'required' : score >= 0.2 ? 'supportive' : 'irrelevant', reason: query ? '与当前话语相关' : '最近共同经历' } })
      .sort((a, b) => b.score - a.score || String(b.at).localeCompare(String(a.at))).slice(0, maxEpisodes))
  }
  const checks = selected.map((s) => ({ slotKey: s.slotKey, role: s.reason.startsWith('场景优先') ? 'required' : (s.score >= 0.35 ? 'supportive' : 'irrelevant'), sourceRefs: s.sourceRefs.length, confidence: s.confidence }))
  const blocked = selected.filter((s) => !s.sourceRefs.length).map((s) => ({ slotKey: s.slotKey, reason: 'no_source' }))
  return {
    ok: true,
    scene: String(scene),
    states: selected.map((s) => ({ id: s.id, slotKey: s.slotKey, summary: s.summary, sourceRefs: s.sourceRefs, confidence: s.confidence, reason: s.reason, role: checks.find((c) => c.slotKey === s.slotKey)?.role ?? 'supportive' })),
    episodes,
    dropped: [...charDropped, ...dropped],
    charBudget: maxChars,
    checks,
    blocked,
    trace: {
      intent: String(query).slice(0, 80),
      need: selected[0]?.slotKey ?? null,
      boundary: selected.find((s) => s.slotKey === 'user.sensitivities')?.summary ?? null,
      selectedBecause: selected.map((s) => s.reason),
      evidenceRefs: [...new Set([...selected.flatMap((s) => s.sourceRefs), ...episodes.map((e) => e.ref)])].slice(0, 10),
    },
  }
}

export function verifyMentalSelection(result) {
  if (!result) return { ok: false, reason: 'missing_result' }
  const bad = (result.states ?? []).filter((s) => !s.sourceRefs?.length || (s.sourceRefs ?? []).length === 0)
  return { ok: bad.length === 0, blocked: bad.map((s) => s.slotKey), checks: result.checks ?? [] }
}

export function mentalStateBrief(result) {
  if (!result?.states?.length && !result?.episodes?.length) return ''
  const parts = []
  for (const s of result.states ?? []) if (s.role !== 'irrelevant') parts.push(`- ${compactText(s.summary, { maxChars: 160 })}`)
  for (const e of result.episodes ?? []) if (e.role !== 'irrelevant') parts.push(`- 原话/经历：${compactText(e.text, { maxChars: 200 })}`)
  return '【心智状态】\n' + parts.join('\n')
}
