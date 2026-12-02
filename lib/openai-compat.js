/** v54 OpenAI 兼容最小接口：只做非流式 chat/completions。 */
export async function openAiChat(body = {}, { complete } = {}) {
  if (typeof complete !== 'function') throw new Error('llm_unavailable')
  const messages = Array.isArray(body.messages) ? body.messages : []
  if (!messages.length) throw new Error('messages_required')
  const system = messages.filter((m) => m.role === 'system').map((m) => String(m.content ?? '')).join('\n')
  const user = messages.filter((m) => m.role !== 'system').map((m) => String(m.content ?? '')).join('\n')
  const content = String(await complete({ system, user }) ?? '')
  return {
    id: 'chatcmpl_' + Date.now().toString(36),
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: String(body.model ?? 'dsh-mind'),
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  }
}
