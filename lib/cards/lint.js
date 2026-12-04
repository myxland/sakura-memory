/**
 * 建卡校对（规则引擎）：不调用模型，按 v6 的写法逐条检查。
 *
 * 输出可执行的问题清单：等级 + 字段 + 说明 + 修改建议。
 * 设计原则：
 * - 写行为，不写形容词；写正向，不列禁词（列了会被复读）。
 * - 反应表 ≥3、示例对话 ≥2、规则 ≥3；没有世界/作息只提示，不算错。
 */
const GENERIC = /^(温柔|可爱|善良|傲娇|高冷|活泼|安静|聪明|有趣|开朗|内向|外向)+$/
const BANNED_WORD = /不要|不许|禁止|别说|不能/

function asList(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean)
  return String(v ?? '').split(/\n/).map((x) => x.trim()).filter(Boolean)
}

/** @returns {{score:number, issues:Array<{id:string,level:'error'|'warn'|'info',field:string,message:string,fix:string}>}} */
export function lintCard(card = {}) {
  const issues = []
  const add = (id, level, field, message, fix) => issues.push({ id, level, field, message, fix })
  const name = String(card.name ?? '').trim()
  if (!name) add('name.missing', 'error', 'name', '没有名字。', '填一个具体的名字（可带称呼习惯）。')
  else if (name.length < 1) add('name.short', 'warn', 'name', '名字太短。', '至少给一个可称呼的名字。')

  const oneLine = String(card.oneLine ?? card.one_line ?? '').trim()
  if (!oneLine) add('oneLine.missing', 'error', 'oneLine', '没有一句话性格。', '写一句具体的行为倾向，例如「话少，只说自己确定的事」。')
  else if (GENERIC.test(oneLine)) add('oneLine.generic', 'warn', 'oneLine', '一句话性格只有形容词。', '换成可观察的行为：她遇到事会怎么做。')
  else if (oneLine.length < 6) add('oneLine.short', 'warn', 'oneLine', '一句话性格太短。', '补一个具体场景或反应。')

  const traits = card.traits ?? {}
  const values = Object.values(traits).filter((v) => Number.isFinite(Number(v)))
  if (values.length >= 3 && new Set(values.map(Number)).size === 1) {
    add('traits.flat', 'warn', 'traits', '六维全一样，人物会没有侧重。', '至少拉开 2–3 个维度，让她的反应有偏向。')
  }

  const voice = card.voice ?? {}
  const examples = [...asList(voice.examples), ...asList(voice['例句'])]
  if (!examples.length) add('voice.examples', 'warn', 'voice.examples', '没有例句，模型学不到语气。', '给 2–3 句她真会说的话（只示范语气，不固定）。')
  if (!String(voice.address ?? voice['称呼你'] ?? '').trim()) add('voice.address', 'warn', 'voice.address', '没有称呼方式。', '写她怎么称呼对方，例如「你」或「搭档」。')

  const rules = asList(card.rules)
  if (rules.length < 3) add('rules.few', 'warn', 'rules', `行为规则只有 ${rules.length} 条。`, '补到 3–7 条，写「怎么做」而不是「是什么」。')
  const negativeRules = rules.filter((r) => BANNED_WORD.test(r) && /[，。；]/.test(r) === false)
  if (negativeRules.length) {
    add('rules.negative', 'warn', 'rules', `有 ${negativeRules.length} 条规则只写「不要/禁止」，容易被模型复读。`, '改成行为方向：例如「不把话题拉回吃饭」→「聊到吃的时候，最多提一句」。')
  }

  const banned = asList(card.banned)
  if (banned.length > 5) add('banned.long', 'warn', 'banned', `「不主动提」清单有 ${banned.length} 条，太长会稀释注意力。`, '压到 5 条以内；其余改成行为方向。')

  const reactions = Array.isArray(card.reactions) ? card.reactions.filter((r) => r && r.scene && r.reaction) : []
  if (reactions.length < 3) add('reactions.few', 'warn', 'reactions', '反应表不足 3 条，人物遇到事时没样本。', '补：被夸、被冷落、被误解、被道歉、被叫外号……')
  const weakReactions = reactions.filter((r) => GENERIC.test(String(r.reaction).trim()))
  if (weakReactions.length) add('reactions.generic', 'warn', 'reactions', '反应表里有只写形容词的反应。', '写成动作/台词：例如「被夸→愣一下，然后转移话题」。')

  const dialogues = Array.isArray(card.dialogues) ? card.dialogues.filter((d) => d && d.user && d.reply) : []
  if (dialogues.length < 2) add('dialogues.few', 'warn', 'dialogues', '示例对话不足 2 组，学不到接话节奏。', '补 2–3 组「用户说→她回」，注明只示范语气。')

  if (!String(card.world ?? '').trim()) add('world.empty', 'info', 'world', '没有世界/场景。', '可空；有地点、日常、禁忌时补一句，人物会更稳。')
  const routine = Array.isArray(card.routine) ? card.routine : []
  if (!routine.length) add('routine.empty', 'info', 'routine', '没有作息。', '可空；补一条「时段-在做什么」，她就知道这个点该在干嘛。')

  const errors = issues.filter((i) => i.level === 'error').length
  const warns = issues.filter((i) => i.level === 'warn').length
  const score = Math.max(0, 100 - errors * 25 - warns * 8)
  return { score, issues }
}

/** 只返回可以自动修的低风险建议（给后续「一键修复」用）。 */
export function autoFixHints(card = {}) {
  const { issues } = lintCard(card)
  return issues.filter((i) => ['oneLine.generic', 'rules.negative', 'banned.long', 'reactions.generic'].includes(i.id))
}
