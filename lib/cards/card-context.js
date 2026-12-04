/** v58 卡片资料独立查询：世界/作息/目标/恐惧/底线。 */
export function cardContext(card = {}, { section = 'all' } = {}) {
  const pick = (k) => (section === 'all' || section === k ? card[k] : undefined)
  return {
    ok: true,
    world: pick('world') ?? '',
    routine: pick('routine') ?? [],
    goals: pick('goals') ?? [],
    fears: pick('fears') ?? [],
    boundaries: pick('boundaries') ?? [],
    triggers: pick('triggers') ?? [],
    knowledge: pick('knowledge') ?? [],
    firstMessage: pick('firstMessage') ?? '',
    alternateGreetings: pick('alternateGreetings') ?? [],
  }
}
