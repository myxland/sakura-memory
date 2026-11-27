/** T13 把卡的 voice 变成可注入的说话方式提示。 */
const LABEL = { address: '称呼你', form: '自称', length: '句长', tone: '语气', particle: '语气词', examples: '例句' }

export function voiceBrief(voice = {}, { max = 120 } = {}) {
  if (!voice || typeof voice !== 'object') return ''
  const parts = []
  for (const [k, v] of Object.entries(voice)) {
    const text = String(v ?? '').trim()
    if (!text) continue
    if (k === 'examples') parts.push('例句：' + text.slice(0, 60))
    else if (LABEL[k]) parts.push(LABEL[k] + '：' + text.slice(0, 24))
  }
  if (!parts.length) return ''
  return '【说话方式】' + parts.join('；').slice(0, max)
}
