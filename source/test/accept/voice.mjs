#!/usr/bin/env node
/** TTS（VOICE-TTS）验收：无宿主能力时如实失败。 */
import { ttsAvailable, speak } from '../../lib/voice/tts.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('VOICE-TTS-1', '无宿主 TTS 时明确不可用，不伪造音频', async () => {
  eq(ttsAvailable(null), false, '不可用')
  eq((await speak(null, { text: '你好' })).reason, 'tts_unavailable', '原因')
  eq((await speak({ speak: async () => ({ ok: true, url: 'x' }) }, { text: '你好' })).ok, true, '可用时')
  eq((await speak({ speak: async () => ({ ok: true }) }, { text: '' })).reason, 'empty_text', '空文本')
  return '降级'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# TTS（VOICE-TTS）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
