/** v58 指代消解：显式名字之外，用最近人物/唯一候选解析“她/他/对方”。 */
export const PRONOUN_RE = /她|他|对方|那个人|这人/

export function resolveReference({ query = '', persons = [], lastPersonId = '', roomParticipants = [] } = {}) {
  const text = String(query ?? '')
  const byId = new Map(persons.map((p) => [String(p.id), p]))
  if (!PRONOUN_RE.test(text)) return { ok: false, reason: 'no_pronoun' }
  if (lastPersonId && byId.has(String(lastPersonId))) return { ok: true, person: byId.get(String(lastPersonId)), reason: 'last_person' }
  const room = [...new Set(roomParticipants.map(String))].map((id) => byId.get(id)).filter(Boolean)
  if (room.length === 1) return { ok: true, person: room[0], reason: 'single_room_participant' }
  const nonOwner = persons.filter((p) => p.role !== 'owner')
  if (nonOwner.length === 1) return { ok: true, person: nonOwner[0], reason: 'single_person' }
  return { ok: false, reason: 'ambiguous', candidates: nonOwner.map((p) => ({ id: p.id, name: p.name })).slice(0, 5) }
}
