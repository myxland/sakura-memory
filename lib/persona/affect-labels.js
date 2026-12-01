/** v51 八维情绪标签：只做展示层的派生映射，不替代六轴状态。 */
const KEYS = ['calm', 'lonely', 'wistful', 'flutter', 'unreconciled', 'weary', 'dazed', 'tender']
const LABEL = { calm: '安宁', lonely: '闷得慌', wistful: '失落', flutter: '心动', unreconciled: '不甘', weary: '乏', dazed: '发空', tender: '心疼' }

export function affectLabels(state = {}) {
  const p = Number(state.pleasure ?? state.valence ?? 0)
  const a = Number(state.arousal ?? 0)
  const c = Number(state.connection ?? 0)
  const d = Number(state.dominance ?? 0)
  const out = {}
  for (const k of KEYS) out[k] = 0
  if (p > 0.2 && a < 0.5) out.calm = 0.8
  if (c < -0.2) out.lonely = 0.7
  if (p < -0.15 && a < 0.4) out.wistful = 0.6
  if (p > 0.2 && a > 0.35) out.flutter = 0.8
  if (p < -0.2 && d > 0.2) out.unreconciled = 0.7
  if (p < -0.25 && a < 0.35) out.weary = 0.7
  if (Math.abs(p) < 0.15 && a < 0.3) out.dazed = 0.5
  if (c > 0.25 && p < 0.2) out.tender = 0.6
  const top = Object.entries(out).sort((x, y) => y[1] - x[1]).filter(([, v]) => v > 0)
  return { values: out, label: top[0] ? LABEL[top[0][0]] : '平稳', key: top[0]?.[0] ?? null }
}
