/**
 * 把 DSH 的 ctx.llm 包成 complete({system,user})。
 * 只做一次非流式调用；usage 回调给调用方记账。
 */
export function createLlmComplete(ctx, { provider, model, maxTokens = 2000, temperature, onUsage } = {}) {
  return async ({ system = '', user = '', messages: inputMessages } = {}) => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 90000)
    timer.unref?.()
    let llm = null
    try { llm = typeof ctx?.get === 'function' ? ctx.get('llm') : null } catch { llm = null }
    if (!llm || typeof llm.stream !== 'function') throw new Error('no_llm')
    let routeProvider = provider
    let routeModel = model
    try {
      const providers = typeof llm.listProviders === 'function' ? llm.listProviders() : []
      if (!routeProvider && providers.length) routeProvider = providers[0]?.id
      if (routeProvider && !routeModel && typeof llm.listModels === 'function') {
        const models = await llm.listModels(routeProvider)
        routeModel = models[0]?.id
      }
    } catch { /* ignore */ }
    if (!routeProvider || !routeModel) throw new Error('no_model')
    let text = ''
    let finishKind = ''
    try {
      const msgs = Array.isArray(inputMessages) && inputMessages.length ? inputMessages : [{ role: 'user', content: [{ type: 'text', text: String(user) }] }]
      for await (const chunk of llm.stream({
        provider: routeProvider,
        model: routeModel,
        system: String(system),
        messages: msgs,
        maxTokens,
        ...(Number.isFinite(Number(temperature)) ? { temperature: Number(temperature) } : {}),
        signal: ctrl.signal,
      })) {
        if (chunk?.type === 'text-delta') text += String(chunk.text ?? '')
        else if (chunk?.type === 'usage' && typeof onUsage === 'function') onUsage(chunk.usage)
        else if (chunk?.type === 'finish') { finishKind = chunk.reason?.kind ?? ''; if (finishKind === 'error') throw new Error(chunk.reason.failure?.message || 'model_error'); if (finishKind === 'max-tokens') throw new Error('model_truncated') }
      }
      if (!text.trim()) throw new Error('empty_model')
      return text
    } finally {
      clearTimeout(timer)
    }
  }
}
