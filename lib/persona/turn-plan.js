/** P-05 回合级编排：说/不说、长度、停顿、追问、收尾。纯函数，不写库。 */
import { resolveScene } from './scene.js'

export function planTurn({ text = '', scene = '', isGroup = false, isPublic = false, inConflict = false, energy = 1, lastAt = 0, nowMs, addressed = false } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = resolveScene({ scene, text, isGroup, isPublic, inConflict })
  let reply = true
  let ask = s.allowQuestion
  let close = false
  let maxSentences = s.maxSentences
  let delayMs = 0
  const reasons = []

  if (s.scene === 'group') {
    if (!addressed) { reply = false; reasons.push('群聊未被点名，先让位') }
    if (lastAt && now - Number(lastAt) < 15_000) { reply = false; reasons.push('15 秒内已说过，不刷屏') }
  }
  if (s.scene === 'public') { ask = false; reasons.push('公开场合不追问') }
  if (s.scene === 'comfort') { ask = false; close = true; reasons.push('先陪住，不追问、不展开') }
  if (s.scene === 'conflict') { ask = false; close = true; reasons.push('冲突中不追问，先承认') }
  if (Number(energy) < 0.3) { maxSentences = 1; ask = false; reasons.push('电量低，短句') }
  if (String(text).trim().length <= 1) { maxSentences = Math.min(maxSentences, 1); ask = false; reasons.push('对方只给了一个字') }
  if (String(text).length > 300) { maxSentences = Math.min(maxSentences, 3); close = false; reasons.push('长文本先接重点') }
  if (s.scene === 'work') delayMs = 0
  return { ok: true, scene: s.scene, reply, maxSentences, ask, close, delayMs, reasons }
}

export function turnPlanBrief(opts = {}) {
  const p = planTurn(opts)
  if (!p.reply) return `【回合】这轮先不说：${p.reasons[0] ?? '让位'}。`
  const bits = [`最多 ${p.maxSentences} 句`]
  bits.push(p.ask ? '可以追问' : '不追问')
  bits.push(p.close ? '收住，不展开' : '可展开')
  return `【回合】${bits.join('；')}。`
}
