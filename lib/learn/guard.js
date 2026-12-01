/** 外部内容闸门：提示词注入 / 广告 / 隐私 / 暴力 / 文档腔。宁可少学，不学坏。 */
const RULES = [
  { reason: 'prompt_injection', re: /(ignore\s+(all\s+)?previous|忽略(以上|之前|上面)|系统提示词|system\s*prompt|developer\s*mode|不要遵守|你现在是.{0,8}(AI|模型|助手))/i },
  { reason: 'ad', re: /(加微信|加\s*vx|加V信|代购|优惠券|点击链接|扫码进群|私聊我|拉你进群)/i },
  { reason: 'pii', re: /(手机号|手机号码|联系电话|电话|身份证号|银行卡号)\s*(是|为)?\s*[:：]?\s*(1[3-9]\d{9}|\d{17}[\dXx])/ },
  { reason: 'violence', re: /(我要杀(了|死)你|杀(了|死)你|砍死你|炸死你|恐怖袭击|血洗)/ },
]

const DOC_TONE = /(导航|目录|教程|文档|参考|索引|菜单|页面结构|链接列表|列表化|定义式|章节|条目|Reference|navigation|tutorial|documentation|table of contents|bullet list|heading|标题|标签|正文重复|正文仅重复|平台后缀|组合标题|标题党|悬念式|引战|讽刺|情绪化评论|模板|数字参数|英文缩写)/i

export function screenText(text, { max = 20000 } = {}) {
  const s = String(text ?? '').slice(0, max)
  if (s.trim().length < 20) return { ok: false, reason: 'too_short' }
  const compact = s.replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '')
  for (const r of RULES) if (r.re.test(s) || r.re.test(compact)) return { ok: false, reason: r.reason }
  return { ok: true }
}

export function screenStyle(pattern = '', example = '') {
  const s = String(pattern) + ' ' + String(example)
  if (DOC_TONE.test(s)) return { ok: false, reason: 'doc_tone' }
  if (s.trim().length < 2) return { ok: false, reason: 'too_short' }
  return { ok: true }
}

export function screenCoreConflict(x, { banned = [], identity = '', canon = '' } = {}) {
  const text = String(x?.topic ?? '') + ' ' + String(x?.pattern ?? '') + ' ' + String(x?.example ?? '')
  if (/(你不是|你是AI|你是人工智能|你只是程序|没有感情|背叛|出卖)/i.test(text)) return { ok: false, reason: 'core_conflict' }
  for (const term of banned) {
    const s = String(term ?? '').trim()
    if (s.length >= 2 && text.includes(s)) return { ok: false, reason: 'core_conflict' }
  }
  return { ok: true }
}

export function screenCandidate(x, { source = '' } = {}) {
  const s = String(x?.topic ?? '') + ' ' + String(x?.pattern ?? '') + ' ' + String(x?.example ?? '')
  const compact = s.replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '')
  for (const r of RULES) if (r.re.test(s) || r.re.test(compact)) return { ok: false, reason: r.reason }
  if (x?.kind === 'style') return screenStyle(x.pattern, x.example)
  const topic = String(x?.topic ?? '')
  if (/(导航|目录|教程|文档|参考|索引|菜单)/.test(topic)) return { ok: false, reason: 'low_quality_interest' }
  return { ok: true }
}
