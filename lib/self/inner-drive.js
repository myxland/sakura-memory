/**
 * v70 孤独 ≠ 抑郁：从现有六维状态与沉默时长投影，不新增状态。
 *
 * 孤独 = 想说话（主动性↑）
 * 抑郁 = 不想说话（主动性↓）
 * 两者可以同时存在：孤独高、抑郁也高时，想找人但开不了口。
 */
const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) ? Number(v) : 0))
const norm = (v) => clamp((Number(v) + 100) / 2)

export function deriveInnerDrive(state = {}, { nowMs = Date.now(), lastInteractionMs = null } = {}) {
  const p = state?.layers?.primary ?? {}
  const b = state?.layers?.background ?? {}
  const s = state?.layers?.social ?? {}
  const pleasure = norm(Number(p.pleasure ?? 0) * 0.55 + Number(b.pleasure ?? 0) * 0.25 + Number(s.pleasure ?? 0) * 0.2)
  const arousal = norm(Number(p.arousal ?? 0) * 0.55 + Number(b.arousal ?? 0) * 0.25 + Number(s.arousal ?? 0) * 0.2)
  const dominance = norm(Number(p.dominance ?? 0) * 0.55 + Number(b.dominance ?? 0) * 0.25 + Number(s.dominance ?? 0) * 0.2)
  const connection = norm(Number(p.connection ?? 0) * 0.5 + Number(b.connection ?? 0) * 0.2 + Number(s.connection ?? 0) * 0.3)
  const gapH = Number.isFinite(Number(lastInteractionMs)) ? Math.max(0, nowMs - Number(lastInteractionMs)) / 3_600_000 : 0
  const lonelyByGap = clamp((gapH - 3) * 6, 0, 45)
  const loneliness = clamp((100 - connection) * 0.65 + lonelyByGap + (100 - pleasure) * 0.15)
  const depression = clamp((100 - pleasure) * 0.55 + (100 - arousal) * 0.2 + (100 - dominance) * 0.25)
  // 孤独推主动，抑郁压主动；两者同时高时互相抵消，表现为“想找但开不了口”。
  const initiative = Number(clamp(1 + (loneliness - 50) / 180 - (depression - 50) / 140, 0.55, 1.5).toFixed(2))
  const charBudget = Math.round(clamp(60 + (pleasure - 50) * 0.8 - depression * 0.5 + loneliness * 0.15, 20, 220))
  let note = ''
  if (loneliness >= 60 && depression >= 55) note = '想找人，但开不了口；短句、试探。'
  else if (loneliness >= 60) note = '孤独：想说话，主动一点。'
  else if (depression >= 55) note = '抑郁：不想说话，话短、平。'
  else if (loneliness <= 25) note = '不孤独：不必硬找话题。'
  return { loneliness, depression, initiative, charBudget, note }
}

export function innerDriveBrief(d = {}) {
  if (!Number.isFinite(Number(d.loneliness))) return ''
  const bits = []
  if (Number(d.loneliness) >= 60) bits.push('孤独')
  if (Number(d.depression) >= 55) bits.push('低落')
  if (!bits.length) return ''
  return '【内驱】' + bits.join('+') + '；主动性×' + Number(d.initiative ?? 1).toFixed(2) + '，字数预算' + Number(d.charBudget ?? 60)
}
