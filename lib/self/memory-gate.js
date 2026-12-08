/** v65 自然聊天记忆门：先判断“这句话值不值得记”。 */
export const DURABILITY = Object.freeze({ TEMPORARY: 'temporary', SCHEDULED: 'scheduled', DURABLE: 'durable', NORMAL: 'normal' })

const QUESTION = /(?:[?？]\s*$)|(?:吗|呢|么)\s*[。！？!?]?\s*$/
const HYPOTHETICAL = /如果|假如|要是|万一|假设|想象|做梦|游戏里|小说里|电影里|台词|角色扮演|扮演|假装/
const QUOTE = /^(?:他|她|朋友|有人说|网上说|小说里|电影里|书里|老师说)[^。！？\n]{0,12}(?:说|讲|写)/
const GREETING = /^(?:你好|嗨|在吗|早上好|晚安|哈哈|嘿嘿|谢谢|辛苦了|嗯|哦|好的|收到)[。！？!?~\s]*$/

export function classifyUtterance(text = '') {
  const s = String(text ?? '').trim()
  if (!s) return { capture: false, reason: 'empty', importance: 0 }
  if (QUESTION.test(s)) return { capture: false, reason: 'question', importance: 0 }
  if (HYPOTHETICAL.test(s)) return { capture: false, reason: 'hypothetical', importance: 0 }
  if (QUOTE.test(s)) return { capture: false, reason: 'quote', importance: 0 }
  if (GREETING.test(s)) return { capture: false, reason: 'greeting', importance: 0 }
  const temporary = /今天|今晚|刚刚|刚才|现在|这会儿|待会|等会/.test(s)
  const scheduled = /明天|后天|下周|下个月|明年|周末|月底|周五|周六|周日/.test(s)
  const durable = /一直|从小|总是|从来|每次|每年|生日|住在|工作|家人|妈妈|爸爸|妈|爸|哥哥|姐姐|妹妹|弟弟|朋友|喜欢|讨厌|不吃|过敏/.test(s)
  const durability = scheduled ? DURABILITY.SCHEDULED : temporary ? DURABILITY.TEMPORARY : durable ? DURABILITY.DURABLE : DURABILITY.NORMAL
  const importance = durability === DURABILITY.TEMPORARY ? 0.35 : durability === DURABILITY.SCHEDULED ? 0.65 : durability === DURABILITY.DURABLE ? 0.65 : 0.5
  return { capture: true, reason: 'candidate', durability, importance }
}

/** 只返回是否值得进入候选；详细原因给测试/调试。 */
export function shouldCapture(text = '') {
  return classifyUtterance(text).capture
}
