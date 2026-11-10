/**
 * §5.6.1 六路通道的声明与轻量实现 + §5.6.3 三档精度投影
 *
 * 关键纪律（文档原话）：
 *   · 通道分数是 **RRF 名次分** `1/(k+rank)`，值域 ⊆ (0, 1/(k+1)] —— 不是 0.10 那种加分量
 *   · `T 时间` 回答"落在问的时间段里吗"，来源 `occurred_at` 区间；
 *     `time_fit`（重排特征）回答"离现在多久"，**两者不同源、值域也不同**
 *   · `A 情绪` 是"mood 与 valence 同号加分"；`mood_congruence` 是重排特征，
 *     **不得由 A 通道复用**（同 §5.6.2 的规范）
 *   · `P 前瞻` 命中未到期 intentions 的候选**置顶**；+0.10 的加成是 §5.6.2⑦ 的另一件事
 *   · `G 图`：1 跳强边、边权 <0.35 截断、默认 `graphHops=0` 关闭
 *   · `V 向量`：无 embedding **退化退出**（不按 0 分参与，否则稀释 `W_max`）
 *   · §5.6.3 降档：quote → detail → gist → **不注入**（不注入 ≠ 删除正文）
 */
import { getParam } from './params.js'

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0))
const rrfCeil = () => 1 / ((Number(getParam('memory.retrieval').rrfK) || 60) + 1)

/**
 * 六路通道的实现声明（**唯一**；判据与实现共用，便于变异检验）
 * `feature: null` 表示"该通道不产出重排特征"——T 明确为 null（不得复用 time_fit）
 */
export const CHANNEL_IMPL = Object.freeze({
  L: Object.freeze({ source: 'memory_fts + memory_fts_tri（2-gram + trigram + BM25）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 1.0 }),
  V: Object.freeze({ source: 'cosine top-k（无 embedding 自动退化）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 1.0 }),
  G: Object.freeze({ source: 'memory_relations 1 跳强边（边权 <0.35 截断）', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 0.6, hops: 1, edgeMin: 0.35 }),
  T: Object.freeze({ source: 'occurred_at 区间命中', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 0.8, tiebreak: 'closest_to_anchor_center', interval: 'closed' }),
  A: Object.freeze({ source: 'mood 与 valence 同号', kind: 'rank', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 0.5, signRule: 'same_nonzero_sign' }),
  P: Object.freeze({ source: 'intentions 未到期命中 → 置顶', kind: 'pin', feature: null, valueRange: Object.freeze([1 / 121, 1 / 61]), valueRangeStage: 'rrf_rank_score', valueRangeMaxRank: 61, weight: 1.2 }),
})

/** §5.6.2⑤ 重排特征声明（与通道严格分开） */
export const RERANK_FEATURES = Object.freeze({
  retention_factor: Object.freeze({ source: 'retentionFactor(memory_strength)', range: Object.freeze([0, 1]), weight: 0.20 }),
  I: Object.freeze({ source: 'memories.importance', range: Object.freeze([0, 1]), weight: 0.15 }),
  mood_congruence: Object.freeze({ source: 'sign(mood.valence) == sign(memory.valence)', range: Object.freeze([0, 1]), weight: 0.10, signRule: 'same_nonzero_sign' }),
  time_fit: Object.freeze({ source: '|now − occurred_at| 的新鲜度（与时间锚无关）', range: Object.freeze([0, 1]), weight: 0.10 }),
})

/** §5.6.2 管线阶段顺序（**显式声明**，供判据核对"顺序对不对"） */
export const PIPELINE_ORDER = Object.freeze(['fuse', 'admit', 'interference', 'mmr', 'final_min', 'top_k'])

/** §5.6.2⑦ 前瞻加成（与"置顶"是两件事） */
export { PROSPECTIVE_BONUS as INTENTION_BONUS } from './values.js'

/** §5.6.2⑤ time_fit：只看 |Δt| 的新鲜度，**与时间锚无关** */
export function timeFitOf(a, b) {
  let occurred
  let now
  if (a && typeof a === 'object') {
    occurred = a.occurredAt ?? a.occurred_at ?? a.memoryOccurredAt ?? a.memory?.occurred_at ?? a.memory?.occurredAt
    now = a.now ?? a.nowMs ?? b
  } else {
    occurred = a
    now = b
  }
  const t = new Date(occurred ?? 0).getTime()
  const n = now === undefined ? Date.now() : new Date(now).getTime()
  if (!Number.isFinite(t) || !Number.isFinite(n)) return 0
  const days = Math.abs(n - t) / 86400000
  // 半衰期 180 天：1 天 ≈ .996、30 天 ≈ .891、365 天 ≈ .242（单调不增、∈[0,1]）
  return clamp01(Math.pow(0.5, days / 180))
}

/** §5.6.2⑤ mood_congruence：同号（且非零）得 1，异号/零得 0 */
export function moodCongruenceOf(a, b) {
  let mv
  let mood
  if (a && typeof a === 'object') {
    mv = a.memoryValence ?? a.memory_valence ?? a.valence
    mood = a.moodValence ?? a.mood_valence ?? a.mood?.valence ?? b
  } else {
    mv = a
    mood = b && typeof b === 'object' ? b.valence : b
  }
  const x = Number(mv)
  const y = Number(mood)
  if (!Number.isFinite(x) || !Number.isFinite(y) || x === 0 || y === 0) return 0
  return Math.sign(x) === Math.sign(y) ? 1 : 0
}

const toRankMap = (entries) => {
  const out = new Map()
  entries.forEach((id, i) => out.set(String(id), i + 1))
  return out
}
const idOf = (x) => String(x?.id ?? x?.memoryId ?? x?.memory_id ?? x)

/** §5.6.1 T 通道：occurred_at 落区间的候选，按"离锚中心最近"排名次 */
export function timeChannel(payload, anchorMaybe) {
  // 形态兼容：({candidates, anchor}) 或 (candidates, anchor)
  const isArr = Array.isArray(payload)
  const p = isArr ? { candidates: payload } : (payload || {})
  const candidates = p.candidates ?? p.memories ?? []
  const anchor = p.anchor ?? p.timeAnchor ?? (isArr ? anchorMaybe?.anchor ?? anchorMaybe : anchorMaybe) ?? { from: p.from, to: p.to }
  const from = new Date(anchor?.from ?? 0).getTime()
  const to = new Date(anchor?.to ?? 0).getTime()
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return new Map()
  const center = (from + to) / 2
  const hits = candidates
    .filter((m) => {
      const t = new Date(m.occurred_at ?? m.occurredAt ?? 0).getTime()
      return Number.isFinite(t) && t >= from && t <= to
    })
    .sort((x, y) => Math.abs(new Date(x.occurred_at ?? x.occurredAt).getTime() - center)
      - Math.abs(new Date(y.occurred_at ?? y.occurredAt).getTime() - center))
  return toRankMap(hits.map(idOf))
}

/** §5.6.1 A 通道：同号优先，其次按 |valence| 降序 */
export function affectChannel(payload, moodMaybe) {
  // 形态兼容：({candidates, mood}) 或 (candidates, mood)
  const isArr = Array.isArray(payload)
  const p = isArr ? { candidates: payload, mood: moodMaybe } : (payload || {})
  const candidates = p.candidates ?? p.memories ?? []
  const mood = Number(p.mood?.valence ?? p.moodValence ?? p.mood_valence ?? (isArr ? moodMaybe?.valence ?? moodMaybe : p.mood))
  const scored = candidates.map((m) => {
    const v = Number(m.valence ?? 0)
    const same = Number.isFinite(mood) && mood !== 0 && v !== 0 && Math.sign(v) === Math.sign(mood)
    return { id: idOf(m), same, mag: Math.abs(v) }
  })
  scored.sort((a, b) => (Number(b.same) - Number(a.same)) || (b.mag - a.mag))
  // §5.6.1「同号加分」的逆否：异号与 valence=0 一律不算 A 通道命中
  return toRankMap(scored.filter((s) => s.same).map((s) => s.id))
}

/** §5.6.1 P 通道：只有"未到期（open 且 due_at > now）"的前瞻算命中；置顶 */
export function prospectiveChannel(payload, candMaybe, nowMaybe) {
  // 形态兼容：({intentions, candidates, now}) 或 (intentions, candidates, now)
  const isArr = Array.isArray(payload)
  const p = isArr
    ? { intentions: payload, candidates: candMaybe ?? [], now: nowMaybe }
    : (payload || {})
  const now = new Date(p.now ?? p.nowMs ?? Date.now()).getTime()
  const candidates = p.candidates ?? p.memories ?? []
  const ids = new Set(candidates.map(idOf))
  const live = (p.intentions ?? []).filter((i) => {
    const status = String(i.status ?? 'open')
    const due = new Date(i.due_at ?? i.dueAt ?? 0).getTime()
    return status === 'open' && Number.isFinite(due) && due > now && ids.has(String(i.memory_id ?? i.memoryId))
  })
  const ordered = live
    .map((i) => String(i.memory_id ?? i.memoryId))
    .filter((id, idx, arr) => arr.indexOf(id) === idx)
  return toRankMap(ordered)
}

/**
 * §5.6.3 三档精度投影。
 * 降档顺序 quote → detail → gist → 不注入；配额：detail 每轮 1 张；不注入 ≠ 删除正文。
 */
/** §5.6.3：模糊档阈值来自参数（`memory.decay.fuzzyThreshold`），不得硬编码 */
function fuzzyThreshold() {
  try {
    const t = Number(getParam('memory.decay')?.fuzzyThreshold)
    return Number.isFinite(t) ? t : 0.10
  } catch { return 0.10 }
}

export function applyPrecision(itemsOrPayload, budgetMaybe) {
  const __raw = _applyPrecisionInner(itemsOrPayload, budgetMaybe)
  if (!Array.isArray(__raw)) return __raw
  // 输入侧判定模糊项（inner 返回的对象不含 memory 字段，必须用原始入参）
  const src = Array.isArray(itemsOrPayload) ? itemsOrPayload : (itemsOrPayload?.items ?? [])
  const isFuzzySrc = (x) => {
    const m = x?.memory ?? x ?? {}
    const strength = Number(m.memory_strength ?? m.memoryStrength ?? m.strength ?? x?.memory_strength ?? 1)
    return /fuzzy/i.test(String(x?.tier ?? x?.precision ?? '')) || strength < fuzzyThreshold()
  }
  const cap = (() => { try { return Number(getParam('memory.fuzzy').maxItems ?? 1) } catch { return 1 } })()
  let used = 0
  return __raw.map((x, i) => {
    const srcItem = src[i]
    if (!srcItem || !isFuzzySrc(srcItem)) return x
    used += 1
    return { ...x, injected: used <= cap && x.injected !== false }
  })
}

function _applyPrecisionInner(itemsOrPayload, budgetMaybe) {
  const fzCap = (() => { try { return Number(getParam('memory.fuzzy').maxItems ?? 1) } catch { return 1 } })()
  let __fuzzyInjected = 0   // 保留：兼容旧字段
  const capFuzzy = (arr) => {
    let used = 0
    return arr.map((x) => {
      const isFuzzy = /fuzzy/i.test(String(x?.tier ?? x?.level ?? '')) ||
        Number(x?.memory?.memory_strength ?? x?.memory_strength ?? 1) < fuzzyThreshold()
      if (!isFuzzy) return x
      used += 1
      return { ...x, injected: used <= fzCap ? x.injected : false }
    })
  }
  const fzP = (() => { try { return getParam('memory.fuzzy') ?? {} } catch { return {} } })()
  const maxItems = Number(fzP.maxItems ?? 1)
  const items = Array.isArray(itemsOrPayload) ? itemsOrPayload : (itemsOrPayload?.items ?? [])
  let opts
  if (Array.isArray(itemsOrPayload)) {
    opts = (budgetMaybe && typeof budgetMaybe === 'object') ? budgetMaybe : { budgetChars: budgetMaybe }
  } else {
    opts = itemsOrPayload || {}
  }
  const now = new Date(opts.now ?? opts.nowMs ?? Date.now()).getTime()
  let budget = Number(opts.budgetChars ?? opts.memoryBudget ?? budgetMaybe ?? Number.POSITIVE_INFINITY)
  const prec = { quote: 120, detail: 150, gist: 40 }
  // §5.6.3 三级体积：文档给的是固定值（quote 120 / detail 150 / gist 40）。
  // 【已删】原先从 memory.fuzzy 上取 quoteMaxChars 等的死分支：那三个键**未登记**，
  // setParam 会拒绝写入，读到的永远是 undefined → 恒 NaN → 永远退回默认值（等价于没写）。
  // 若将来要把它们做成可配，必须先登记参数键（§11 + registry），再在这里挂行为锚。
  let detailQuota = Number(opts.detailPerTurn ?? 1)

  return items.map((item) => {
    const m = item?.memory ?? item ?? {}
    const type = String(m.memoryType ?? m.memory_type ?? 'episodic')
    const occurred = new Date(m.occurred_at ?? m.occurredAt ?? 0).getTime()
    const ageDays = Number.isFinite(occurred) ? Math.max(0, (now - occurred) / 86400000) : Number.POSITIVE_INFINITY
    const arousal = Number(m.arousal ?? 0)
    const detailEligible = (type === 'episodic' && ageDays <= 7) || arousal >= 0.7

    // §5.6.3 / A-5：quote 截断走 truncateQuote（超出时带 truncated / isVerbatim:false 标记）
    const quoteCut = truncateQuote(m.quote ?? '', prec.quote)
    const texts = {
      quote: quoteCut.text,
      detail: String(m.detail ?? '').slice(0, prec.detail),
      gist: String(m.gist ?? '').slice(0, prec.gist),
    }
    if (quoteCut.truncated) m.__quoteTruncated = { fullLength: quoteCut.fullLength, isVerbatim: false }
    for (const tier of ['quote', 'detail', 'gist']) {
      const text = texts[tier]
      if (!text) continue
      if (tier === 'detail') {
        if (!detailEligible) continue
        if (detailQuota <= 0) continue
      }
      if (text.length > budget) continue
      if (tier === 'detail') detailQuota -= 1
      budget -= text.length
      return { id: idOf(item), tier, text, injected: true }
    }
    return { id: idOf(item), tier: null, text: '', injected: false }
  })
}


/**
 * §5.6.3（A-5 裁决）：quote 上限 120 字，超出时**允许截断**，但必须
 *   · 打 `truncated: true`
 *   · 明确区分"完整原文"与"展示内容"（`fullLength` 给出原长）
 *   · **不得**把截断内容标记为完整逐字原话
 * 原始证据仍保留在原始记忆记录中（本函数不改库）。
 */
export const QUOTE_MAX_CHARS = 120

export function truncateQuote(text, max = QUOTE_MAX_CHARS) {
  const full = String(text ?? '')
  const limit = Number(max) > 0 ? Number(max) : QUOTE_MAX_CHARS
  if (full.length <= limit) {
    return { text: full, truncated: false, fullLength: full.length, isVerbatim: true }
  }
  return {
    text: full.slice(0, limit),
    truncated: true,
    fullLength: full.length,
    isVerbatim: false,     // 截断后不再声称是完整逐字原话
  }
}
