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
    voice: analyzeVoice(list),
    knobs: deriveKnobs({ avgChars: total ? chars / total : 0, questionRate: ratio(questions, total), exclaimRate: ratio(exclaims, total), emojiRate: ratio(emoji, total), particleRate: ratio(particles, total), listRate: ratio(listy, total) }),
    updatedAt: new Date(nowMs).toISOString(),
  }
}


/** 声音画像：只保留聚合统计，不存原句。 */
export function analyzeVoice(texts = []) {
  const list = Array.from(texts ?? []).map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 200)
  const sentences = list.flatMap(splitSentences)
  const joined = list.join('\n')
  const count = (re) => (joined.match(re) || []).length
  const particles = [...new Set((joined.match(/[吧呢啊呀嘛哦啦么哈嘿]/g) || []))]
  const freq = new Map()
  for (const s of list) {
    const chars = s.replace(/[\s，。！？、,.!?“”"'「」（）()\[\]]/g, '')
    for (let n = 2; n <= 3; n += 1) {
      for (let i = 0; i + n <= chars.length; i += 1) {
        const g = chars.slice(i, i + n)
        if (!/[\u4e00-\u9fa5]/.test(g)) continue
        freq.set(g, (freq.get(g) || 0) + 1)
      }
    }
  }
  const topPhrases = [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([g]) => g)
  return {
    sentences: sentences.length,
    avgLen: sentences.length ? Math.round(sentences.reduce((n, x) => n + [...x].length, 0) / sentences.length) : 0,
    punc: { period: count(/。/g), question: count(/[？?]/g), exclaim: count(/[！!]/g), ellipsis: count(/…|\.{3,}/g) },
    particles,
    topPhrases,
  }
}

/** 五个风格旋钮 0..10：从统计先给默认，允许手动覆盖。 */
export function deriveKnobs(profile = {}) {
  const avg = Number(profile.avgChars ?? 0)
  const q = Number(profile.questionRate ?? 0)
  const ex = Number(profile.exclaimRate ?? 0)
  const em = Number(profile.emojiRate ?? 0)
  const pa = Number(profile.particleRate ?? 0)
  const list = Number(profile.listRate ?? 0)
  return {
    abstract: Math.round(Math.min(10, em * 40 + list * 20)),
    sharp: Math.round(Math.min(10, ex * 30 + q * 15)),
    gentle: Math.round(Math.min(10, pa * 60 + em * 20)),
    talkative: Math.round(Math.min(10, avg / 6)),
    imageBias: Math.round(Math.min(10, em * 80)),
  }
}

export const KNOB_LABELS = Object.freeze({ abstract: '抽象度', sharp: '毒舌度', gentle: '温柔度', talkative: '话痨度', imageBias: '发图倾向' })

export function normalizeKnobs(raw = {}, fallback = {}) {
  const out = {}
  for (const k of Object.keys(KNOB_LABELS)) out[k] = Math.max(0, Math.min(10, Math.round(Number(raw?.[k] ?? fallback?.[k] ?? 0))))
  return out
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
  const knobs = profile.knobs ?? null
  if (knobs && Number(knobs.talkative) >= 7) bits.push('话多一点')
  else if (knobs && Number(knobs.talkative) <= 2) bits.push('话少')
  if (knobs && Number(knobs.imageBias) >= 6) bits.push('偶尔配图')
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
  if (next.voice) out.voice = next.voice
  if (oldProfile.knobs) out.knobs = oldProfile.knobs
  return out
}
