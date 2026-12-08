/** v69 风格特征：只聚合统计，不保存/复制原句。 */
const PARTICLES = /[吧呢啊呀嘛哦啦么哈嘿]/
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

function splitSentences(text) {
  return String(text ?? '')
    .replace(/\r/g, '')
    .split(/[。！？!?；;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
}

function ratio(n, d) { return d > 0 ? Number((n / d).toFixed(4)) : 0 }

export function analyzeStyle(texts = [], { source = 'unknown', nowMs = Date.now(), maxSamples = 200 } = {}) {
  const list = Array.from(texts ?? []).map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, maxSamples)
  const sentences = list.flatMap(splitSentences)
  const total = sentences.length
  let chars = 0; let questions = 0; let exclaims = 0; let emoji = 0; let particles = 0; let listy = 0; let firstPerson = 0
  for (const s of sentences) {
    chars += [...s].length
    if (/[?？]$/.test(s)) questions += 1
    if (/[!！]$/.test(s)) exclaims += 1
    if (EMOJI.test(s)) emoji += 1
    if (PARTICLES.test(s)) particles += 1
    if (/^\s*(?:[-*•]|\d+[.)、])\s/.test(s)) listy += 1
    if (/^(?:我|俺|本人)/.test(s)) firstPerson += 1
  }
  return {
    version: 1,
    source,
    samples: list.length,
    confidence: Number(Math.min(1, list.length / 20).toFixed(2)),
    sentences: total,
    avgChars: total ? Number((chars / total).toFixed(1)) : 0,
    questionRate: ratio(questions, total),
    exclaimRate: ratio(exclaims, total),
    emojiRate: ratio(emoji, total),
    particleRate: ratio(particles, total),
    listRate: ratio(listy, total),
    firstPersonRate: ratio(firstPerson, total),
    updatedAt: new Date(nowMs).toISOString(),
  }
}

export function styleBrief(profile = {}) {
  if (!profile || Number(profile.samples) < 3) return ''
  const bits = []
  if (Number(profile.avgChars) > 0 && Number(profile.avgChars) <= 18) bits.push('句子偏短')
  else if (Number(profile.avgChars) >= 38) bits.push('句子偏长')
  if (Number(profile.questionRate) >= 0.18) bits.push('常反问')
  if (Number(profile.exclaimRate) >= 0.2) bits.push('感叹多')
  if (Number(profile.emojiRate) >= 0.15) bits.push('偶尔用表情')
  if (Number(profile.particleRate) >= 0.35) bits.push('语气词自然')
  if (Number(profile.listRate) <= 0.05) bits.push('少列清单')
  if (Number(profile.firstPersonRate) >= 0.3) bits.push('常从自己说起')
  return bits.length ? '【说话习惯】' + bits.join('；') + '。' : ''
}


/** 风格漂移：0 同，1 完全不同；只比较可观测特征。 */
export function styleDrift(oldProfile = {}, next = {}) {
  const keys = ['avgChars', 'questionRate', 'exclaimRate', 'emojiRate', 'particleRate', 'listRate', 'firstPersonRate']
  let max = 0; let n = 0
  for (const k of keys) {
    const a = Number(oldProfile?.[k] ?? 0); const b = Number(next?.[k] ?? 0)
    const scale = k === 'avgChars' ? Math.max(20, a, b) : 1
    max = Math.max(max, Math.min(1, Math.abs(a - b) / scale)); n += 1
  }
  return n ? Number(max.toFixed(4)) : 0
}

export function mergeStyle(oldProfile = null, next = {}, { alpha = 0.2 } = {}) {
  if (!oldProfile || !Number(oldProfile.samples)) return { ...next, version: 1 }
  const w = Math.max(0.05, Math.min(0.5, Number(alpha) || 0.2))
  const keys = ['avgChars', 'questionRate', 'exclaimRate', 'emojiRate', 'particleRate', 'listRate', 'firstPersonRate']
  const out = { ...oldProfile, version: Number(oldProfile.version ?? 1) + 1, updatedAt: next.updatedAt ?? new Date().toISOString() }
  for (const k of keys) out[k] = Number((Number(oldProfile[k] ?? 0) * (1 - w) + Number(next[k] ?? 0) * w).toFixed(4))
  out.samples = Number(oldProfile.samples ?? 0) + Number(next.samples ?? 0)
  out.confidence = Number(Math.min(1, out.samples / 20).toFixed(2))
  out.source = String(next.source ?? oldProfile.source ?? 'unknown')
  return out
}
