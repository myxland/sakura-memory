/**
 * TTS 适配层（P2）。
 * 宿主没有语音能力时如实失败，不伪造音频。
 */
export function ttsAvailable(host = null) {
  return Boolean(host && typeof host.speak === 'function')
}

export async function speak(host, { text, voice = '' } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  if (!ttsAvailable(host)) return { ok: false, reason: 'tts_unavailable' }
  try {
    const r = await host.speak({ text: t.slice(0, 1000), voice })
    return r && r.ok ? { ok: true, ...r } : { ok: false, reason: r?.reason ?? 'tts_failed' }
  } catch (error) {
    return { ok: false, reason: String(error.message ?? error) }
  }
}
