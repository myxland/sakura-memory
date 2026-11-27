/** T20 主动投递：只走宿主 sessionController + agent.followup。 */
export async function deliverToSession({ controller, sessionId, text = '在吗？', nowMs } = {}) {
  if (!sessionId) return { ok: false, error: 'target_session_missing' }
  if (!controller || typeof controller.resolveAgent !== 'function') return { ok: false, error: 'host_unavailable' }
  let resolved = null
  try { resolved = await controller.resolveAgent(String(sessionId)) } catch (error) { return { ok: false, error: 'resolve_failed', detail: String(error.message ?? error) } }
  if (resolved?.error) return { ok: false, error: 'resolve_failed', detail: String(resolved.error) }
  const agent = resolved?.agent ?? resolved
  if (!agent || typeof agent.followup !== 'function') return { ok: false, error: 'followup_unavailable' }
  try {
    agent.followup({ id: 'msg_proactive_' + (Number.isFinite(nowMs) ? nowMs : Date.now()), role: 'user', content: [{ type: 'text', text: String(text).slice(0, 500) }], source: { kind: 'proactive' } })
    return { ok: true, delivered: 1, sessionId: String(sessionId) }
  } catch (error) { return { ok: false, error: 'followup_failed', detail: String(error.message ?? error) } }
}
