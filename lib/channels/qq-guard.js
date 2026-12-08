/**
 * v70 QQ 硬规则：不自动加好友/加群；只允许用户已加入的会话。
 *
 * 这是代码层的最后一道门，不依赖提示词。
 */
const AUTO_ADD = /(add[_-]?friend|add[_-]?group|join[_-]?group|invite[_-]?friend|request[_-]?friend|make[_-]?friend|group[_-]?invite|加好友|加群|拉群|邀请入群)/i

export function guardQqAction(action = '') {
  const a = String(action ?? '').trim()
  if (!a) return { ok: false, reason: 'missing_action' }
  if (AUTO_ADD.test(a)) return { ok: false, reason: 'auto_add_forbidden', action: a }
  return { ok: true, action: a }
}

export function qqConversationAllowed({ conversationId = '', allowlist = [] } = {}) {
  const id = String(conversationId ?? '').trim()
  const list = Array.isArray(allowlist) ? allowlist.map(String) : []
  if (!id) return { ok: false, reason: 'missing_conversation' }
  if (!list.length) return { ok: false, reason: 'allowlist_required' }
  return list.includes(id) ? { ok: true } : { ok: false, reason: 'not_allowlisted' }
}
