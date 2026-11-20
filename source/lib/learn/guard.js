/** 外部内容闸门：提示词注入 / 广告 / 隐私 / 暴力。宁可少学，不学坏。 */
const RULES = [
  { reason: 'prompt_injection', re: /(ignore\s+(all\s+)?previous|忽略(以上|之前|上面)|系统提示词|system\s*prompt|developer\s*mode|不要遵守|你现在是.{0,8}(AI|模型|助手))/i },
  { reason: 'ad', re: /(加微信|加\s*vx|加V信|代购|优惠券|点击链接|扫码进群|私聊我|拉你进群)/i },
  { reason: 'pii', re: /(1[3-9]\d{9}|\d{17}[\dXx]|身份证号|银行卡号)/ },
  { reason: 'violence', re: /(杀(了|死)|砍死|炸死|恐怖袭击|血洗)/ },
]

export function screenText(text, { max = 20000 } = {}) {
  const s = String(text ?? '').slice(0, max)
  if (s.trim().length < 20) return { ok: false, reason: 'too_short' }
  const compact = s.replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '')
  for (const r of RULES) if (r.re.test(s) || r.re.test(compact)) return { ok: false, reason: r.reason }
  return { ok: true }
}

export function screenCandidate(x) {
  const s = String(x?.topic ?? '') + ' ' + String(x?.pattern ?? '') + ' ' + String(x?.example ?? '')
  const compact = s.replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '')
  for (const r of RULES) if (r.re.test(s) || r.re.test(compact)) return { ok: false, reason: r.reason }
  return { ok: true }
}
