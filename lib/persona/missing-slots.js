/** P1-1：按场景列出还缺的状态槽；只提示可自然问一句，不强迫补全。 */
const BY_SCENE = {
  comfort: ['user.current_needs', 'user.sensitivities', 'relationship.trust'],
  conflict: ['relationship.conflicts', 'user.sensitivities', 'relationship.trust'],
  work: ['relationship.commitments', 'user.current_needs'],
  private: ['user.preferences', 'shared.open_loops', 'relationship.trust'],
  group: ['group.roles', 'group.open_loops', 'group.commitments'],
  public: ['user.preferences', 'shared.open_loops'],
}
const ASK = {
  'user.current_needs': '先接住还是先问一句',
  'user.sensitivities': '有没有不能碰的边界',
  'relationship.trust': '现在该靠近还是保持距离',
  'relationship.conflicts': '冲突有没有修复',
  'relationship.commitments': '有没有答应过的事',
  'user.preferences': '有没有已知偏好',
  'shared.open_loops': '有没有没聊完的事',
  'group.roles': '群里谁在什么位置',
  'group.open_loops': '群里有没有没聊完的事',
  'group.commitments': '群里有没有答应过的事',
}

export function planMissingSlots({ states = [], scene = 'private', query = '' } = {}) {
  const present = new Set((states ?? []).map((x) => x.slotKey))
  const wanted = BY_SCENE[String(scene)] ?? BY_SCENE.private
  const missing = wanted.filter((k) => !present.has(k)).slice(0, 2)
  const text = missing.length ? '【还缺】' + missing.map((k) => k + '：' + (ASK[k] ?? '')).join('；') + '。只在自然时问一句，不要为补槽硬问。' : ''
  return { ok: true, scene: String(scene), missing, text, asked: Boolean(query) && missing.length > 0 }
}
