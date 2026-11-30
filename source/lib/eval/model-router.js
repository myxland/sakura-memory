/**
 * v42 模型路由器分类器：用注入的 `complete` 判断本轮路由，返回
 * `emotion_naming` / `allow_advice` / `normal`。
 *
 * 与 v41 的关键词路由器（`router.js`）的关系：
 * - 分类器是**可选前置**；它失败（缺 complete、超时、JSON 不合法、标签越界）时
 *   回退到 v41 规则路由器，再失败才 `normal`（fail-open，不阻断对话）。
 * - 本模块不发起任何网络请求；由调用方注入 `complete`，因此可离线用 fake 测试。
 */
import { callWithTimeout } from './invoke.js'
import { routeReply } from './router.js'

export const ROUTER_LABELS = Object.freeze(['emotion_naming', 'allow_advice', 'normal'])

/** 标签 → 现有局部策略名（`round.js` 的 STYLE_RULES 键）。 */
export const LABEL_TO_POLICY = Object.freeze({
  emotion_naming: 'emotion_naming',
  allow_advice: 'emotion_naming_allow_advice',
  normal: 'normal',
})

const LABEL_ALIASES = new Map([
  ['emotion_naming', 'emotion_naming'],
  ['emotion-naming', 'emotion_naming'],
  ['emotionnaming', 'emotion_naming'],
  ['emotion_naming_allow_advice', 'allow_advice'],
  ['情绪命名', 'emotion_naming'],
  ['emotion', 'emotion_naming'],
  ['allow_advice', 'allow_advice'],
  ['allow-advice', 'allow_advice'],
  ['allowadvice', 'allow_advice'],
  ['advice', 'allow_advice'],
  ['给建议', 'allow_advice'],
  ['normal', 'normal'],
  ['none', 'normal'],
  ['no_route', 'normal'],
  ['普通', 'normal'],
])

export function normalizeLabel(raw) {
  const key = String(raw ?? '').trim().toLowerCase()
  return LABEL_ALIASES.get(key) ?? ''
}

export function policyForLabel(label) {
  return LABEL_TO_POLICY[normalizeLabel(label)] ?? 'normal'
}

const MAX_TEXT = 1200

/** 分类提示词：只输出 JSON；同时给“最后一条”和“更早发言”，因为是否问办法只看最后一条。 */
export function buildClassifierPrompt({ userText = '', lastText = userText, persona = '' } = {}) {
  const user = [
    persona ? `角色设定：${String(persona).slice(0, 200)}` : '',
    '判断「下一条回复」该采用哪种策略，只能选一个标签：',
    '- emotion_naming：用户在做自我否定或情绪表达，应先准确说出情绪并正常化，不给建议。',
    '- allow_advice：情绪信号同上，但用户明确在问办法，可在命名情绪后给一个简短建议。',
    '- normal：普通闲聊、提问或元评论，不需要情绪命名。',
    '只看用户说的话；不要假设未提供的助手回复。',
    `用户最后一条发言：${String(lastText ?? '').slice(0, MAX_TEXT) || '(空)'}`,
    `用户更早的发言：${String(userText ?? '').slice(0, MAX_TEXT) || '(空)'}`,
    '只输出 JSON，不要 markdown、不要解释：{"label":"emotion_naming|allow_advice|normal","reason":"不超过40字"}',
  ].filter(Boolean).join('\n')
  return { system: '你是对话路由分类器，只输出一个 JSON 对象。', user }
}

/** 解析分类器回复；失败时给出明确原因，不猜标签。 */
export function parseClassifierReply(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return { ok: false, reason: 'empty_reply', label: '', raw }
  const fenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  let jsonText = ''
  const m = fenced.match(/\{[\s\S]*\}/)
  if (m) jsonText = m[0]
  else if (/^[a-z_]+\s*$/i.test(fenced)) return parseLabelOnly(fenced, raw)
  if (!jsonText) return { ok: false, reason: 'no_json', label: '', raw }
  let parsed
  try { parsed = JSON.parse(jsonText) } catch (error) { return { ok: false, reason: `bad_json:${error.message}`, label: '', raw } }
  if (!parsed || typeof parsed !== 'object') return { ok: false, reason: 'not_object', label: '', raw }
  const picked = parsed.label ?? parsed.policy ?? parsed.intent ?? parsed.route ?? parsed.意图
  const label = normalizeLabel(picked)
  if (!label) return { ok: false, reason: 'invalid_label', label: '', value: String(picked ?? ''), raw }
  return { ok: true, reason: String(parsed.reason ?? parsed.why ?? parsed.理由 ?? '').slice(0, 200), label, raw }
}

/** 容忍只回一个标签词的模型（无 JSON）。 */
function parseLabelOnly(text, raw) {
  const label = normalizeLabel(text)
  if (!label) return { ok: false, reason: 'invalid_label', label: '', value: text, raw }
  return { ok: true, reason: '', label, raw }
}

function labelFromRulePolicy(policy) {
  if (policy === 'emotion_naming_allow_advice') return 'allow_advice'
  if (policy === 'emotion_naming') return 'emotion_naming'
  return 'normal'
}

/** 分类器回退：抓不到模型就退到 v41 关键词路由器；路由器自己抛错则 normal。 */
function fallbackRoute({ reason, userText, lastText, rules }) {
  let ruled
  try { ruled = typeof rules === 'function' ? rules(String(userText), { lastText: String(lastText) }) : null } catch { ruled = null }
  const label = labelFromRulePolicy(ruled?.policy)
  return {
    ok: true,
    source: ruled?.reasons?.length ? 'fallback_rules' : 'fallback_default',
    label,
    policy: policyForLabel(label),
    reason: `降级：${reason}`,
    degraded: true,
    fallbackReason: reason,
    rulePolicy: ruled?.policy ?? 'normal',
    ruleReasons: ruled?.reasons ?? [],
  }
}

/**
 * 分类一次路由。
 * @returns {Promise<{ok:true,label:string,policy:string,source:'model'|'fallback_rules'|'fallback_default',reason:string,degraded:boolean,fallbackReason?:string}>}
 */
export async function classifyRoute({
  complete,
  userText = '',
  lastText = userText,
  persona = '',
  timeoutMs = 15000,
  signal = null,
  rules = routeReply,
} = {}) {
  const prompt = buildClassifierPrompt({ userText, lastText, persona })
  if (typeof complete !== 'function') return fallbackRoute({ reason: 'missing_complete', userText, lastText, rules })
  let text
  try {
    text = await callWithTimeout(complete, prompt, { timeoutMs, signal })
  } catch (error) {
    return fallbackRoute({ reason: error?.code === 'ETIMEDOUT' ? 'timeout' : `complete_error:${error?.message ?? error}`, userText, lastText, rules })
  }
  const parsed = parseClassifierReply(text)
  if (!parsed.ok) return { ...fallbackRoute({ reason: parsed.reason, userText, lastText, rules }), raw: String(text ?? '').slice(0, 200) }
  return {
    ok: true,
    source: 'model',
    label: parsed.label,
    policy: policyForLabel(parsed.label),
    reason: parsed.reason,
    degraded: false,
    raw: parsed.raw.slice(0, 200),
  }
}

/**
 * 把分类器包成 `runRound` / `runHeartBatch` 可用的 `stylePolicy(item)`：
 * 返回 Promise<string policy>；每题只调一次分类器（由 runner 保证）。
 * `onResult` 可收集逐题判定，供 holdout 报告使用。
 */
export function makePolicyResolver({ complete, persona = '', timeoutMs = 15000, rules = routeReply, signal = null, onResult = null } = {}) {
  return async (item) => {
    const dialogue = (item?.dialogue ?? []).filter((d) => d.role === 'A').map((d) => String(d.content ?? ''))
    const lastText = dialogue.length ? [...dialogue].reverse()[0] : ''
    const out = await classifyRoute({ complete, userText: dialogue.join(' '), lastText, persona, timeoutMs, rules, signal })
    if (typeof onResult === 'function') onResult({ id: item?.id, ...out })
    return out.policy
  }
}
