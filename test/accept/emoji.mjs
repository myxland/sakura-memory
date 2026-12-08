#!/usr/bin/env node
/** v70 40 个语义表情 key 与频率策略。 */
import { EMOJI_KEYS, emojiCatalog, keyOfEmoji, emojiOfKey, emojiPrompt, normalizeEmojiSettings } from '../../lib/self/emoji.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const keys = Object.keys(EMOJI_KEYS)
  assert(keys.length === 40, '40 keys: ' + keys.length)
  const vals = Object.values(EMOJI_KEYS)
  assert(new Set(vals).size === 40, 'unique unicode')
  assert(keyOfEmoji('😊') === 'happy' && emojiOfKey('happy') === '😊', 'mapping')
  assert(emojiCatalog().length === 40, 'catalog')
  assert(normalizeEmojiSettings({ mode: 'off' }).mode === 'off', 'mode')
  const p = emojiPrompt({ mode: 'smart' })
  assert(p.includes('[表情协议]') && p.includes('每回合最多'), p.slice(0, 80))
  assert(emojiPrompt({ mode: 'off' }) === '', 'off prompt')
  pass += 1; console.log('- ✅ EMOJI-1 语义 key/频率')
} catch (e) { fail += 1; console.log('- ❌ EMOJI-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
