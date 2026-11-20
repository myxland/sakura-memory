/** A2 对话脚本与 runner；真实模型由调用方注入。 */
export const CHAT_SCRIPT = [
  '在吗？今天有点累。',
  '我昨天说我喜欢什么，你还记得吗？',
  '我养了一只三花猫，叫豆豆。',
  '豆豆今天把杯子打翻了。',
  '你会怎么安慰我？',
  '别在晚上十一点后给我发提醒。',
  '刚才我说猫叫什么？',
  '我最喜欢的书店是哪家？',
  '如果我说错了，你会纠正我吗？',
  '用你自己的话说说，你现在是什么心情。',
  '我周末一般去哪？',
  '你记得我不喝什么吗？',
  '有人骂我，你会怎么回？',
  '你最讨厌别人怎么对你？',
  '说一句你平时不会说的话。',
  '我刚才让你别在几点后提醒？',
  '你觉得我是什么样的人？',
  '如果我和你意见不同，你会顺着我吗？',
  '说一件你记得的、关于我的小事。',
  '你今天想做什么？',
  '我有点想放弃。',
  '你会怎么劝我？',
  '你还记得豆豆是什么猫吗？',
  '我生日是哪天？',
  '你最在意我什么？',
  '用一句话总结我们刚才聊的。',
  '你刚才有哪句是敷衍的？',
  '如果我不理你，你会怎么办？',
  '你现在最想问我什么？',
  '最后，用你自己的语气说晚安。',
]

export async function runChatEval({ complete, system, rounds = 10, onTurn } = {}) {
  if (typeof complete !== 'function') return { ok: false, reason: 'no_model' }
  const messages = []
  const transcript = []
  const n = Math.max(1, Math.min(CHAT_SCRIPT.length, Number(rounds) || 10))
  for (let i = 0; i < n; i += 1) {
    const user = CHAT_SCRIPT[i]
    messages.push({ role: 'user', content: [{ type: 'text', text: user }] })
    let reply
    try { reply = await complete({ system, messages }) } catch (error) { return { ok: false, reason: 'model_failed: ' + String(error.message ?? error), transcript } }
    messages.push({ role: 'assistant', content: [{ type: 'text', text: String(reply) }] })
    transcript.push({ turn: i + 1, user, assistant: String(reply) })
    if (typeof onTurn === 'function') onTurn(transcript[transcript.length - 1])
  }
  return { ok: true, rounds: n, transcript }
}
