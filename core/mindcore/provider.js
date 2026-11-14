/**
 * Mind Core 首版 · 在线 LLM Provider
 *
 * 约束（裁决）：
 * - 密钥只从环境变量读取，**不得**写入仓库、日志或审计正文
 * - 有明确超时与错误传播；错误分型可判别
 * - 接口可替换：调用方注入 fetchImpl / baseUrl / model
 */
export const DEFAULT_TIMEOUT_MS = 15000
export const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
export const DEFAULT_MODEL = 'gpt-4o-mini'

export class ProviderError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'ProviderError'
    this.code = code
    Object.assign(this, extra)
  }
}

/** 从环境变量构造配置；绝不回显密钥本身 */
export function configFromEnv(env = process.env) {
  const apiKey = env.MINDCORE_API_KEY ?? env.OPENAI_API_KEY ?? null
  return {
    apiKey,
    baseUrl: env.MINDCORE_BASE_URL ?? DEFAULT_BASE_URL,
    model: env.MINDCORE_MODEL ?? DEFAULT_MODEL,
    timeoutMs: Number(env.MINDCORE_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS),
    hasKey: typeof apiKey === 'string' && apiKey.length > 0,
  }
}

/** 脱敏：任何对外输出只显示形状，不显示密钥 */
export function describeConfig(cfg = {}) {
  const key = typeof cfg.apiKey === 'string' ? cfg.apiKey : ''
  return {
    baseUrl: cfg.baseUrl ?? DEFAULT_BASE_URL,
    model: cfg.model ?? DEFAULT_MODEL,
    timeoutMs: cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    keyPresent: cfg.hasKey === true || key.length > 0,
    keyLength: key.length,
  }
}

export function createProvider(options = {}) {
  const {
    apiKey = null, baseUrl = DEFAULT_BASE_URL, model = DEFAULT_MODEL,
    timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = globalThis.fetch,
  } = options
  if (!apiKey) throw new ProviderError('E_PROVIDER_NO_KEY', '缺少 API 密钥（MINDCORE_API_KEY 或 OPENAI_API_KEY）')
  if (typeof fetchImpl !== 'function') throw new ProviderError('E_PROVIDER_NO_FETCH', '当前环境没有可用的 fetch')

  async function chat({ messages, temperature = 0.3, maxTokens = 512 } = {}) {
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new ProviderError('E_PROVIDER_BAD_INPUT', 'messages 不能为空')
    }
    const deadline = Date.now() + timeoutMs
    const remaining = () => Math.max(0, deadline - Date.now())
    // F-02：超时必须覆盖"请求 + 响应体读取 + 解析"全过程，不能只包住 fetch
    const withDeadline = (promise, label) => {
      const ms = remaining()
      if (ms <= 0) return Promise.reject(new ProviderError('E_PROVIDER_TIMEOUT', `模型调用超时（${timeoutMs}ms，阶段：${label}）`))
      let timer = null
      const guard = new Promise((_, reject) => {
        timer = setTimeout(() => {
          // D9：超时后中止底层请求，避免 socket 悬留
          try { controller?.abort() } catch { /* ignore */ }
          reject(new ProviderError('E_PROVIDER_TIMEOUT', `模型调用超时（${timeoutMs}ms，阶段：${label}）`))
        }, ms)
      })
      return Promise.race([promise, guard]).finally(() => { if (timer) clearTimeout(timer) })
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    let res
    try {
      res = await withDeadline(
        fetchImpl(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
          signal: controller?.signal,
        }),
        'request',
      )
    } catch (e) {
      if (e instanceof ProviderError) throw e
      const aborted = e && (e.name === 'AbortError' || String(e.message).includes('abort'))
      throw new ProviderError(aborted ? 'E_PROVIDER_TIMEOUT' : 'E_PROVIDER_NETWORK',
        aborted ? `模型调用超时（${timeoutMs}ms）` : `模型调用网络失败：${String(e.message)}`, { cause: e })
    }

    if (!res.ok) {
      let body = ''
      try { body = String(await withDeadline(res.text(), 'error-body')).slice(0, 300) } catch { /* 忽略读错误体的失败 */ }
      throw new ProviderError('E_PROVIDER_HTTP', `模型服务返回 ${res.status}`, { status: res.status, body })
    }
    let json
    try { json = await withDeadline(res.json(), 'body') } catch (e) {
      if (e instanceof ProviderError) throw e
      throw new ProviderError('E_PROVIDER_BAD_RESPONSE', '响应不是合法 JSON', { cause: e })
    }
    const text = json?.choices?.[0]?.message?.content
    if (typeof text !== 'string') {
      throw new ProviderError('E_PROVIDER_BAD_RESPONSE', '响应缺少 choices[0].message.content')
    }
    return { text, model: json.model ?? model, usage: json.usage ?? null }
  }

  return { chat, config: describeConfig({ baseUrl, model, timeoutMs, hasKey: true }) }
}

/** 便捷：直接从环境变量创建；缺密钥时给出明确错误 */
export function providerFromEnv(env = process.env, overrides = {}) {
  const cfg = configFromEnv(env)
  if (!cfg.hasKey) {
    throw new ProviderError('E_PROVIDER_NO_KEY', '未配置在线模型密钥：请设置 MINDCORE_API_KEY 或 OPENAI_API_KEY')
  }
  return createProvider({ apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, model: cfg.model, timeoutMs: cfg.timeoutMs, ...overrides })
}

export default Object.freeze({ createProvider, providerFromEnv, configFromEnv, describeConfig, ProviderError, DEFAULT_TIMEOUT_MS })
