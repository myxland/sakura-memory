/**
 * 情绪 → 表达参数（§1.2 判据 4「有脾气」的最小可用实现）。
 *
 * 设计原则（重要）：
 * - **不存情绪状态**，而是从**已有事件**推导。存一个 mood 数字会让它变成又一个可被伪造的状态；
 *   推导出来的东西至少能追到「凭什么现在是这个情绪」。
 * - 只影响**呈现参数**（句长 / 语气词 / 主动性），不影响安全、权限、召回准入。
 * - 范围很小：窗口 7 天、正负两类事件计数，输出三档。
 *
 * 推导规则（写死在这里，别再散落）：
 *   正向：utterance（她自己开口）、reunion（重逢）、evidence_link
 *   负向：refusal（拒绝）、scar_candidate（疤候选）、revise（改口＝承认之前不对）、user_correction
 *   valence = clamp((pos - neg) / (pos + neg + 2), -1, 1)   // 分母 +2 让它趋近 0 而非 ±1
 *   arousal = clamp(count / 20, 0, 1)                       // 互动密度
 */

export const MOOD_WINDOW_MS = 7 * 24 * 3600 * 1000

const POSITIVE = new Set(['utterance', 'reunion', 'evidence_link'])
const NEGATIVE = new Set(['refusal', 'scar_candidate', 'revise', 'user_correction'])

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/**
 * 从事件推导情绪。
 * @param {{events:Array, nowMs?:number, windowMs?:number}} args
 * @returns {{valence:number, arousal:number, positive:number, negative:number, considered:number, windowDays:number}}
 */
export function deriveMood(args = {}) {
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  const windowMs = Number.isFinite(args.windowMs) ? args.windowMs : MOOD_WINDOW_MS
  const from = now - windowMs
  let positive = 0
  let negative = 0
  let considered = 0
  for (const ev of args.events ?? []) {
    if (!ev || typeof ev.type !== 'string') continue
    const at = Date.parse(ev.created_at ?? '')
    if (!Number.isFinite(at) || at < from || at > now) continue
    if (POSITIVE.has(ev.type)) positive += 1
    else if (NEGATIVE.has(ev.type)) negative += 1
    else continue
    considered += 1
  }
  const valence = clamp((positive - negative) / (positive + negative + 2), -1, 1)
  const arousal = clamp(considered / 20, 0, 1)
  return {
    valence: Number(valence.toFixed(3)),
    arousal: Number(arousal.toFixed(3)),
    positive,
    negative,
    considered,
    windowDays: Math.round(windowMs / 86_400_000),
  }
}

/**
 * 情绪 → 表达参数（三档）。
 * @returns {{band:'low'|'mid'|'high', sentence:'short'|'normal', particles:'minimal'|'normal'|'rich',
 *            initiative:number, lines:number, note:string}}
 */
export function expressionOf(mood = {}) {
  const v = Number(mood.valence ?? 0)
  const a = Number(mood.arousal ?? 0)
  const band = v < -0.3 ? 'low' : v > 0.3 ? 'high' : 'mid'
  const sentence = band === 'low' ? 'short' : 'normal'
  const particles = band === 'low' ? 'minimal' : band === 'high' ? 'rich' : 'normal'
  // 主动性：基准 1.0，情绪越正向、互动越密越高；上下限 0.7–1.4
  const initiative = Number(clamp(1 + v * 0.2 + a * 0.2, 0.7, 1.4).toFixed(2))
  const lines = band === 'low' ? 1 : band === 'high' ? 3 : 2
  const note =
    band === 'low'
      ? '情绪偏低：句子更短，少用语气词'
      : band === 'high'
        ? '情绪偏高：句长正常，语气词更多'
        : '情绪平稳：按平时的写法'
  return { band, sentence, particles, initiative, lines, note }
}

/** 状态卡里的一行（很短，进 budget） */
export function moodLine(mood, expr) {
  const m = mood ?? {}
  const e = expr ?? expressionOf(m)
  const v = Number(m.valence ?? 0)
  const label = v < -0.3 ? '低落' : v > 0.3 ? '不错' : '平静'
  return `现在心情：${label}（句长${e.sentence === 'short' ? '短' : '正常'}，语气词${e.particles === 'minimal' ? '少' : e.particles === 'rich' ? '多' : '正常'}，主动性×${e.initiative}）`
}
