/** v35 自动 checkpoint：提示词与机械回退。模型失败不阻断切换。 */
export function buildCheckpointPrompt({ kind = '', ref = '', note = '', recent = [], name = '她' } = {}) {
  const history = (recent ?? []).slice(0, 3).map((x) => `- ${x.kind ?? ''}/${x.ref ?? ''}：${String(x.note ?? '').slice(0, 80)}`).join('\n')
  return [
    `你是${name}。现在要从「${kind || '当前活动'}」切换到下一件事。`,
    ref ? `对象/地点：${ref}` : '',
    note ? `刚才的补充：${note}` : '',
    history ? `最近检查点：\n${history}` : '',
    '用第一人称写一段 30–80 字的检查点，只写：刚才在做什么、和谁、情绪/判断、答应过什么、还没做完什么。',
    '不要编造没发生的事；不要写“作为AI”；不要列清单；只输出这一段。',
  ].filter(Boolean).join('\n')
}

export function fallbackCheckpoint({ kind = '', ref = '', note = '' } = {}) {
  const bits = [`刚才在${kind || '做事'}`]
  if (ref) bits.push(`对象是${ref}`)
  if (note) bits.push(String(note).slice(0, 80))
  bits.push('先记到这里，回来再接上。')
  return bits.join('，')
}
