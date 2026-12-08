/**
 * v70 语义表情：40 个稳定 key + 规范 Unicode + 频率策略。
 *
 * 只保留一套语义协议；图片包是可替换资源，不改变 key。
 */
export const EMOJI_KEYS = Object.freeze({
  happy: '😊', sad: '😢', confused: '😕', watching: '👀', angry: '😠',
  speechless: '😑', doge: '😉', overloaded: '😵‍💫', neutral: '😐', laughing: '😆',
  crying: '😭', sweating: '😅', thinking: '🤔', okay: '👌', nodding: '🙂‍↕️',
  sleeping: '😴', hurt: '🥺', peeking: '🫣', approve: '👍', heart: '🫶',
  shy: '😳', 'star-eyes': '🤩', 'laugh-cry': '😂', touched: '🥹', scared: '😱',
  facepalm: '🤦', 'eye-roll': '🙄', sigh: '😮‍💨', frustrated: '😫', playful: '😜',
  snickering: '🤭', sarcastic: '😏', cool: '😎', celebrate: '🎉', cheer: '💪',
  thanks: '🙏', sorry: '🙇', hug: '🤗', please: '🤲', applause: '👏',
})

export const EMOJI_ALIASES = Object.freeze({ '😄': 'laughing', '🙂': 'happy' })

export const EMOJI_MODES = Object.freeze(['off', 'smart', 'high'])

export function normalizeEmojiSettings(raw = {}) {
  return {
    mode: EMOJI_MODES.includes(String(raw?.mode)) ? String(raw.mode) : 'smart',
    pack: String(raw?.pack ?? 'deepseek').slice(0, 40) || 'deepseek',
    size: Math.max(12, Math.min(64, Number(raw?.size) || 20)),
    maxPerReply: Math.max(0, Math.min(6, Number(raw?.maxPerReply ?? (raw?.mode === 'high' ? 4 : 3)) || 0)),
    custom: String(raw?.custom ?? '').slice(0, 300),
  }
}

const byUnicode = new Map(Object.entries(EMOJI_KEYS).map(([k, v]) => [v, k]))
for (const [e, k] of Object.entries(EMOJI_ALIASES)) byUnicode.set(e, k)

export function keyOfEmoji(emoji) {
  return byUnicode.get(String(emoji ?? '')) ?? null
}

export function emojiOfKey(key) {
  return EMOJI_KEYS[String(key ?? '')] ?? null
}

/** 只对允许的 Unicode 做转写；未知表情原样保留。 */
export function normalizeEmojiText(text) {
  return String(text ?? '').replace(/(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/gu, (m) => EMOJI_KEYS[keyOfEmoji(m)] ? m : m)
}

export function emojiPrompt(settings = {}) {
  const s = normalizeEmojiSettings(settings)
  if (s.mode === 'off') return ''
  const list = Object.values(EMOJI_KEYS).join(' ')
  return '[表情协议] 需要情绪或装饰时，只能从这些规范表情里选：' + list +
    '。每回合最多 ' + s.maxPerReply + ' 个；' + (s.mode === 'high' ? '尽量在合适段落放一个。' : '只在确实有帮助时使用。') +
    '不要把表情放进代码/链接，也不要用来代替正文。' + (s.custom ? '\n' + s.custom : '')
}

export function emojiCatalog() {
  return Object.entries(EMOJI_KEYS).map(([key, emoji]) => ({ key, emoji }))
}
