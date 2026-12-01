/**
 * 试聊预览与使用后诊断（不调用模型，离线可用）。
 *
 * 试聊：用卡的反应表/示例对话给 3 个固定场景各生成一条回复，不写正式记忆。
 * 诊断：对已有回复样本做模式检查（复读开头、客服腔、模板腔、长度、问句）。
 */
const SCENES = Object.freeze([
  { id: 'praise', user: '你今天真好看。', scene: '被夸' },
  { id: 'cold', user: '（半天没回消息）', scene: '被冷落' },
  { id: 'wrong', user: '你是不是根本没在听我说话。', scene: '被误解' },
])

const SERVICE = /作为一个?\s*AI|作为人工智能|语言模型|希望对你有帮助|首先|其次|最后|综上所述|需要注意的是|总而言之/
const TEMPLATE = /嗯嗯|哈哈|确实|其实|反正|说到底|就这样吧/

function reactionFor(card, scene, fallback) {
  const hit = (card.reactions ?? []).find((r) => String(r.scene ?? '').includes(scene))
  return hit && hit.reaction ? String(hit.reaction) : fallback
}

/** 三个固定场景的试聊回复（确定性；同一张卡每次一致）。 */
export function trialChat(card = {}) {
  const traits = card.traits ?? {}
  const verbosity = Number(traits.verbosity ?? 50)
  const warmth = Number(traits.warmth ?? 50)
  const tsundere = String(card.oneLine ?? '').includes('嘴') || (card.rules ?? []).some((r) => String(r).includes('嘴硬'))
  const fallback = {
    被夸: tsundere ? '哼，才没有很开心。' : warmth > 60 ? '谢谢，我有点开心。' : '嗯，谢谢。',
    被冷落: verbosity < 40 ? '（做自己的事，不追问）' : '你忙完了吗？',
    被误解: tsundere ? '没有。' : '我在听，你说。',
  }
  const replies = SCENES.map((s) => {
    const text = reactionFor(card, s.scene, fallback[s.scene])
    return { id: s.id, user: s.user, reply: String(text).slice(0, 120) }
  })
  return { scenes: replies, note: '试聊只用于预览，不写入正式记忆。' }
}

/**
 * 对回复样本做诊断。
 * @param {{samples?:Array<{user?:string, assistant?:string}>, card?:object}} input
 */
export function diagnose({ samples = [], card = {} } = {}) {
  const replies = (samples ?? []).map((s) => String(s.assistant ?? s.reply ?? '').trim()).filter(Boolean)
  const issues = []
  const add = (id, level, message, fix) => issues.push({ id, level, message, fix })

  if (replies.length === 0) {
    add('samples.empty', 'info', '还没有足够的回复样本。', '先聊几句，或使用试聊预览。')
    return { score: 50, issues, stats: { replies: 0 } }
  }

  const first2 = replies.map((r) => r.slice(0, 2))
  const dup = first2.filter((x, i) => first2.indexOf(x) !== i)
  if (dup.length >= 1) add('reply.repeat', 'warn', `有 ${dup.length + 1} 条回复用同样的开头（${dup[0]}…）。`, '换开头，或把固定开场白删掉。')

  const service = replies.filter((r) => SERVICE.test(r))
  if (service.length) add('reply.service', 'warn', `有 ${service.length} 条回复带客服/AI 腔。`, '删掉「作为AI/希望对你有帮助/首先其次」这类结构。')

  const template = replies.filter((r) => TEMPLATE.test(r))
  if (template.length >= Math.max(2, Math.ceil(replies.length / 2))) add('reply.template', 'warn', `「确实/其实/反正」这类词出现在 ${template.length} 条回复里。`, '换成具体内容，不要用万能接话词。')

  const avg = replies.reduce((n, r) => n + r.length, 0) / replies.length
  const wantShort = Number(card.traits?.verbosity ?? 50) < 40
  if (wantShort && avg > 35) add('reply.long', 'warn', `她的话量设定偏少，但平均每条 ${Math.round(avg)} 字。`, '压短，一句一个意思。')
  if (!wantShort && avg < 10 && replies.length >= 3) add('reply.short', 'info', `平均每条 ${Math.round(avg)} 字，偏短。`, '如果她确实话少，可以忽略。')

  const questions = replies.filter((r) => /[?？]/.test(r)).length
  if (questions === replies.length && replies.length >= 3) add('reply.question', 'warn', '每条都以问句收尾。', '不是每轮都要追问，允许停下来。')

  const score = Math.max(0, 100 - issues.filter((i) => i.level === 'warn').length * 12 - issues.filter((i) => i.level === 'info').length * 4)
  return { score, issues, stats: { replies: replies.length, avgChars: Math.round(avg), questions } }
}
