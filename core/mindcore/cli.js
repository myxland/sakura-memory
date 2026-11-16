/**
 * Mind Core 首版 · 对话编排与 CLI
 *
 * 闭环：检索长期记忆 → 拼上下文 → 调在线模型 → 本地治理决定是否落记忆 → 返回答复
 * CLI：init / status / recall / chat / quit
 */
import { randomUUID } from 'node:crypto'
import { startCore } from './runtime.js'
import { searchMemories, buildContext, writeMemory, governCandidate, isQuestion, findDuplicate, detectSensitivity, redactHits, redactText, egressOf, recentMemories, isRequest } from './memory.js'
import { providerFromEnv, describeConfig, configFromEnv, ProviderError } from './provider.js'

/** 把本轮记忆结果翻译成一句人话（CLI 输出与错误提示共用，避免两处口径不一致） */
export function describeStoreOutcome(stored, storeError) {
  if (storeError) return `保存失败（${storeError}）`
  const status = stored?.status ?? null
  if (status === 'succeeded') return '已保存到本地记忆'
  if (status === 'skipped_duplicate') return '此前已保存过，本轮未重复保存'
  if (status === 'rejected') return '未保存（治理规则拒绝）'
  if (status === 'skipped_question') return '未保存（问句不当事实）'
  return '本轮未处理记忆写入'
}

export const SYSTEM_PROMPT = '你是用户的长期记忆助手。只依据给定记忆与用户当前输入作答；不知道就直说。'

/** 组装发送给模型的 messages（把检索结果放进 system 上下文） */
export function buildMessages({ text, memories, hints = [] }) {
  // 试用发现的体验矛盾：输入被脱敏后，模型只看到【已脱敏】，于是回答"我无法记录 / 请重发完整号码"，
  // 而本地其实**已经保存**了。这里把"已脱敏"与"已保存"两件事明确告诉模型，避免它给出自相矛盾的反馈。
  const extra = hints.length > 0 ? `\n\n补充说明：\n${hints.map((h) => `- ${h}`).join('\n')}` : ''
  return [
    { role: 'system', content: `${SYSTEM_PROMPT}\n\n相关记忆：\n${buildContext(memories)}${extra}` },
    { role: 'user', content: String(text) },
  ]
}

/**
 * 一次对话：检索 → 调模型 → 治理写入 → 返回。
 * 记忆写入失败不得吞掉答复，但必须在返回值里标注。
 */
export async function chatOnce(core, provider, options = {}) {
  const { text, limit = 3, remember = true, now = Date.now(), operationId = null } = options
  if (!text || !String(text).trim()) throw new Error('E_CHAT_EMPTY_INPUT: 输入不能为空')

  let memories = []
  let retrievalError = null
  let retrievalFallback = null
  try {
    // D-5：在 SQL 层排除被拦截档位，避免它们先占满 LIMIT 再把可用事实挤空
    memories = searchMemories(core.db, { query: String(text).trim(), limit, excludeBlocked: true })
    // 试用发现：问句与记忆没有共同关键词时（"我平时喝什么茶？" vs "我喜欢喝龙井茶"）检索为 0，
    // 重启后"回忆"实际失效。这里对**问句**做有界回退：仅在 0 命中时取最近 N 条可用记忆，
    // 且仍排除被拦截档位；命中时行为不变。
    if (memories.length === 0 && isQuestion(String(text))) {
      const recent = recentMemories(core.db, { limit, excludeBlocked: true })
      if (recent.length > 0) {
        memories = recent
        retrievalFallback = 'recent'
      }
    }
  } catch (e) {
    retrievalError = e.code ?? 'E_MEMORY_SEARCH'
  }

  // P1-01：本轮输入同样要过治理——确认/拒绝档一律不外发，需脱敏档先遮盖再发。
  // 此前原始 text 直接进 user message，手机号/住址会先出网、再决定是否保存。
  const inputEgress = egressOf(detectSensitivity(String(text).trim()))
  if (inputEgress === 'block') {
    throw new Error('E_EGRESS_BLOCKED: 当前输入包含不允许出网的敏感内容，已阻断本轮外发')
  }
  const safeText = inputEgress === 'raw' ? text : redactText(String(text))

  let stored = null
  let storeError = null
  if (remember) {
    const raw = String(text).trim()
    try {
      // D8：治理必须作用在**用户原话**上，而不是加过前缀的文本
      const verdict = governCandidate({ text: raw })
      // D3：问句不当事实；同样内容不重复写（避免重复问句把真实事实挤出检索窗口）
      if (!verdict.accept) {
        stored = { status: 'rejected', reason: verdict.reason }
      } else if (isQuestion(raw)) {
        stored = { status: 'skipped_question' }
      } else if (isRequest(raw)) {
        // 试用发现："推荐一部科幻电影" 这类请求被当成事实写进库，成为垃圾记忆
        stored = { status: 'skipped_request' }
      } else if (findDuplicate(core.db, `用户说：${raw}`)) {
        stored = { status: 'skipped_duplicate' }
      } else {
        // 高危修复：chat 入口必须自己判敏感度，否则隐私明文会以 normal/allow 出网
        const sensitivity = detectSensitivity(raw)
        const opId2 = operationId ?? `chat-${now}-${randomUUID().slice(0, 8)}`
        stored = writeMemory(core.db, { text: `用户说：${raw}`, operationId: opId2, now, tags: { sensitivity } })
      }
    } catch (e) {
      // D10：对外给域码，原始 sqlite 码只放在 cause 语义里
      const raw = String(e.code ?? '')
      storeError = raw.startsWith('ERR_SQLITE') ? 'E_MEMORY_WRITE' : (e.code ?? 'E_MEMORY_WRITE')
    }
  }

  // P2（第 9 轮核验）：保存确认必须由**本地实际写入结果**决定，不能在写入前就宣称"已保存"。
  const hints = []
  if (inputEgress === 'redact') {
    hints.push('本轮用户输入中的敏感片段已在本地脱敏，你看到的【已脱敏】是占位符，请勿要求用户重新发送。')
  }
  // 试用发现：相关记忆里的敏感内容同样会被遮盖，模型据此回答"没有保存"，与事实相反。
  if (memories.some((m) => egressOf(m.sensitivity) === 'block' || egressOf(m.sensitivity) === 'redact')) {
    hints.push('相关记忆中的【已脱敏】表示该记忆已保存在本地、外发时被遮盖；它确实存在，只是你看不到原文，请勿否认其存在。')
  }
  if (stored?.status === 'succeeded') {
    hints.push('本轮用户陈述已由系统在本地保存为记忆，你可以确认已记住。')
  } else if (stored?.status === 'skipped_duplicate') {
    hints.push('本轮用户陈述此前已保存过，系统未重复保存。')
  } else if (stored?.status === 'rejected') {
    hints.push('本轮用户陈述按治理规则不予保存，请勿声称已记住或已记录。')
  } else if (storeError) {
    hints.push(`本轮用户陈述保存失败（${storeError}），请勿声称已记住或已记录。`)
  }
  const messages = buildMessages({ text: safeText, memories, hints })
  let answer
  try {
    answer = await provider.chat({ messages })
  } catch (e) {
    // P2（第 10 轮核验）：模型失败时记忆可能已经写入，错误对象必须带上该结果，
    // 否则 CLI 只能报"模型不可用"，用户以为什么都没发生。
    if (e && typeof e === 'object') {
      e.stored = stored
      e.storeError = storeError
      e.storeSummary = describeStoreOutcome(stored, storeError)
    }
    throw e
  }

  return { reply: answer.text, model: answer.model, memories: redactHits(memories), retrievalFallback, retrievalError, stored, storeError }
}

const out = (line) => process.stdout.write(`${line}\n`)

/** CLI：参数是命令数组（不含 node 与脚本名） */
export async function runCli(argv = [], deps = {}) {
  const {
    env = process.env, stdout = out, now = Date.now,
    fetchImpl = globalThis.fetch, providerFactory = providerFromEnv,
  } = deps
  const dbPath = env.MINDCORE_DB ?? 'mindcore.db'
  const [command = 'status', ...rest] = argv

  if (command === 'init') {
    const core = startCore({ dbPath, now })
    const info = { dbPath, schemaVersion: core.schema.version, identity: core.identity.instanceId, backup: core.schema.backupPath }
    core.close()
    stdout(`initialised ${JSON.stringify(info)}`)
    return { code: 0, info }
  }

  if (command === 'status') {
    const core = startCore({ dbPath, now })
    const cfg = describeConfig(configFromEnv(env))
    const info = {
      dbPath, schemaVersion: core.schema.version, identity: core.identity.instanceId,
      lock: core.lock, recovery: core.recovery, provider: cfg,
    }
    core.close()
    stdout(`status ${JSON.stringify(info)}`)
    return { code: 0, info }
  }

  if (command === 'recall') {
    const query = rest.join(' ').trim()
    if (!query) { stdout('recall: 缺少检索词'); return { code: 2 } }
    const core = startCore({ dbPath, now })
    let hits = []
    try { hits = redactHits(searchMemories(core.db, { query, limit: Number(env.MINDCORE_LIMIT ?? 5), excludeBlocked: true })) } finally { core.close() }
    stdout(`recall ${JSON.stringify({ query, hits })}`)
    return { code: 0, hits }
  }

  if (command === 'chat') {
    const text = rest.join(' ').trim()
    if (!text) { stdout('chat: 缺少输入'); return { code: 2 } }
    const core = startCore({ dbPath, now })
    try {
      let provider
      try {
        provider = providerFactory(env, { fetchImpl })
      } catch (e) {
        stdout(`chat: 模型不可用 ${e.code ?? ''} ${e.message}`)
        stdout(`chat: 本轮记忆 ${e.storeSummary ?? describeStoreOutcome(null, null)}`)
        return { code: 3, error: e.code ?? 'E_PROVIDER', stored: e.stored ?? null, storeError: e.storeError ?? null }
      }
      let r
      try {
        r = await chatOnce(core, provider, { text, now: now() })
      } catch (e) {
        // 模型调用失败：记忆可能已经写入，必须一并说明，不能只报模型错误
        stdout(`chat: 模型不可用 ${e.code ?? ''} ${e.message}`)
        stdout(`chat: 本轮记忆 ${e.storeSummary ?? describeStoreOutcome(e.stored ?? null, e.storeError ?? null)}`)
        return { code: 3, error: e.code ?? 'E_PROVIDER', stored: e.stored ?? null, storeError: e.storeError ?? null }
      }
      stdout(`reply: ${r.reply}`)
      stdout(`meta ${JSON.stringify({ model: r.model, memories: r.memories.length, retrievalFallback: r.retrievalFallback ?? null, stored: r.stored?.status ?? null, retrievalError: r.retrievalError, storeError: r.storeError })}`)
      return { code: 0, ...r }
    } finally { core.close() }
  }

  if (command === 'quit' || command === 'exit') {
    stdout('bye')
    return { code: 0 }
  }

  stdout(`未知命令：${command}（可用：init / status / recall / chat / quit）`)
  return { code: 2 }
}

export { ProviderError, governCandidate }
export default Object.freeze({ runCli, chatOnce, buildMessages, SYSTEM_PROMPT })
