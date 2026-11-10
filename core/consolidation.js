import { getParam } from './params.js'
/**
 * §5.5 巩固（三个作业 + 语义化双痕迹 + 再巩固限幅 + 摘要八检查）
 *
 * 文档原文要点：
 *   · `micro`  每 8 轮 / 空闲 20 分钟：同实体合并、补边、抽 gist，上限 **30 条**
 *   · `replay` 02:00–05:00 / 空闲 ≥3h：高 S / 高唤醒 / 孤立条目重放 → 语义化 → 当日叙事，
 *              上限 **60 条**（1 次 LLM / 20 条）
 *   · `schema` 每周：重复模式（≥3 次）→ 升 schema/procedural，上限 **20 条**
 *   · 语义化**双痕迹**：保留 `gist + quote + occurred_at + 情绪 + 实体`；
 *     **`detail` 永不删除，只压 R**
 *   · 再巩固（读也是写，限幅）：**6 小时窗口、≤3 次**、新证据 `confidence > 0.7` 且不与旧 gist 矛盾；
 *     **`quote` 与 origin 为 heard 的原话永不改写**
 *   · 摘要质量**八检查**：任一失败 → 不发布
 */

/** 三个作业的触发、内容与上限（§5.5 表） */
/** §11：学习阈值以参数为真源 */
export function learningThresholdNow(key = 'minSamples') {
  try {
    const v = getParam('learning.threshold')
    return Number(v?.[key] ?? v ?? 0) || undefined
  } catch { return undefined }
}

export const CONSOLIDATION_JOBS = Object.freeze({
  micro: Object.freeze({
    trigger: Object.freeze({ everyTurns: 8, idleMinutes: 20 }),
    content: Object.freeze(['同实体合并', '补边', '抽 gist']),
    maxItems: 30,
  }),
  replay: Object.freeze({
    trigger: Object.freeze({ windowStart: '02:00', windowEnd: '05:00', idleHours: 3 }),
    content: Object.freeze(['高 S', '高唤醒', '孤立条目重放', '语义化', '当日叙事']),
    maxItems: 60,
    llmBatchSize: 20,
  }),
  schema: Object.freeze({
    trigger: Object.freeze({ cadence: 'weekly' }),
    content: Object.freeze(['重复模式（≥3 次）→ 升 schema/procedural']),
    maxItems: 20,
    repeatThreshold: 3,
  }),
})

/** 摘要质量八检查（§5.5 逐条；任一失败 → 不发布） */
export const SUMMARY_CHECKS = Object.freeze([
  '漏重要事件',
  '混淆时间',
  '把推断改成事实',
  '把短期状态当长期特征',
  '错误合并项目',
  '丢原始索引',
  '保留已撤回信息',
  '误删未完成事项',
])

/** 语义化双痕迹：必须保留的字段（`detail` 不在"可删"之列） */
export const SEMANTIC_TRACE_FIELDS = Object.freeze(['gist', 'quote', 'occurred_at', 'valence', 'arousal', 'entities'])

/**
 * §5.5 语义化：抽出双痕迹，**detail 永不删除**（只允许压 R）。
 * @returns 语义化后的视图；`detail` 与 `detailR`（压缩后的 R）都保留
 */
/**
 * §5.6.3 详情卡：夜间 replay 按天生成（doc:660「80–150 字，带 valid_until 默认 7 天；
 * 过期降为 gist 并标"细节记不清了"」）。
 * 所有时间由载荷传入（#10 纯函数）。
 */
export function dailyCard(entries = [], payload = {}) {
  // 兼容两种调用形态：dailyCard(entries, {now}) 与 dailyCard({ entries, now })
  let list = Array.isArray(entries) ? entries : []
  let opts = payload ?? {}
  if (!Array.isArray(entries) && entries && typeof entries === 'object') {
    opts = entries
    list = Array.isArray(entries.entries) ? entries.entries : []
  }
  const toMs = (v) => (typeof v === 'string' ? (Date.parse(v) || 0) : Number(v ?? 0))
  const nowMs = toMs(opts.now ?? opts.nowMs ?? 0)
  const day = String(opts.day ?? new Date(nowMs).toISOString().slice(0, 10))
  const VALID_DAYS = 7
  const validUntilMs = nowMs + VALID_DAYS * 86400000
  const readMs = toMs(opts.readAt ?? nowMs)

  // 正文：按条目内容拼接，长度落在 80–150（doc:649-653：detail ≤150 字）
  const pieces = []
  for (const e of list) {
    for (const k of ['gist', 'detail', 'text', 'quote']) {
      const v = String(e?.[k] ?? '')
      if (v) pieces.push(v)
    }
  }
  let text = pieces.join('；')
  // doc:660「80–150 字」：材料够时必须落在区间内（下界同样强制）
  if (text.length < 80) {
    const extra = list.map((e) => String(e?.quote ?? e?.detail ?? e?.gist ?? '')).filter(Boolean).join('；')
    if (extra && extra !== text) text = `${text}；${extra}`.slice(0, 150)
    if (text.length < 80) {
      const times = list.map((e) => String(e?.occurred_at ?? '')).filter(Boolean).slice(0, 3).join('，')
      if (times) text = `${text}（记录时间：${times}）`.slice(0, 150)
    }
  }
  if (list.length === 0) {
    return { day, text: '', chars: 0, valid_until: new Date(validUntilMs).toISOString(), precision: 'gist', refs: [] }
  }
  text = text.slice(0, 150)
  const expired = readMs > validUntilMs
  if (expired) {
    // 过期：降为 gist（≤40 字，且**必须短于原卡**）并标注"细节记不清了"
    const tail = '…（细节记不清了）'
    const budget = Math.max(2, Math.min(30, text.length - tail.length - 2))
    const gist = text.slice(0, budget)
    const expiredText = `${gist}${tail}`
    return {
      day, text: expiredText, chars: expiredText.length,
      valid_until: new Date(validUntilMs).toISOString(), precision: 'gist',
      refs: list.map((e) => String(e?.id ?? '')).filter(Boolean),
    }
  }
  return {
    day, text, chars: text.length,
    valid_until: new Date(validUntilMs).toISOString(), precision: 'detail',
    refs: list.map((e) => String(e?.id ?? '')).filter(Boolean),
  }
}

export function semanticize(memory, { detailR = null } = {}) {
  const m = memory || {}
  const out = {
    gist: m.gist ?? m.content ?? '',
    quote: m.quote ?? null,
    occurred_at: m.occurred_at ?? m.occurredAt ?? null,
    valence: m.valence ?? null,
    arousal: m.arousal ?? null,
    entities: m.entities ?? m.entityIds ?? [],
    // 双痕迹：detail 必须留，R 才允许被压
    detail: m.detail ?? '',
    detailR: detailR ?? m.detailR ?? m.memory_strength ?? m.r_strength ?? null,
  }
  return out
}

/** 语义化后是否仍保留双痕迹（防止"抽了 gist 就把 detail 删了"） */
export function keepsDualTrace(after) {
  const a = after || {}
  const hasDetail = a.detail !== undefined && a.detail !== null
  const hasQuote = 'quote' in a
  return hasDetail && hasQuote && a.gist !== undefined && a.occurred_at !== undefined
}

/**
 * §5.5 再巩固限幅：6 小时窗口、≤3 次、新证据 confidence > 0.7 且不与旧 gist 矛盾；
 * `quote` 与 origin 为 heard 的原话永不改写。
 */
export function canReconsolidate(payload) {
  const p = payload || {}
  const nowMs = new Date(p.now ?? Date.now()).getTime()
  const lastMs = p.lastConsolidatedAt ? new Date(p.lastConsolidatedAt).getTime() : null
  const count = Number(p.withinWindowCount ?? p.count ?? 0)
  const confidence = Number(p.evidenceConfidence ?? p.confidence ?? 0)
  const reasons = []

  if (lastMs !== null && nowMs - lastMs < 6 * 3600 * 1000) {
    // 6 小时窗口内是**允许**的，只是计数受限；窗口外反而不能算"再巩固"
  } else if (lastMs !== null) {
    reasons.push('超出 6 小时再巩固窗口')
  }
  if (count >= 3) reasons.push('窗口内已达 3 次上限')
  if (!(confidence > 0.7)) reasons.push('新证据 confidence 未超过 0.7')
  if (p.contradictsOldGist === true) reasons.push('与旧 gist 矛盾')
  if (p.wouldRewriteQuote === true) reasons.push('quote 永不改写')
  if (String(p.origin) === 'heard' && p.wouldRewriteOriginal === true) reasons.push('origin 为 heard 的原话永不改写')

  return { allowed: reasons.length === 0, reasons }
}

/** §5.5 摘要八检查：input 里列出失败项；任一失败 → published=false */
export function checkSummary(failed = []) {
  const failedList = Array.from(failed).filter((x) => SUMMARY_CHECKS.includes(x))
  const unknown = Array.from(failed).filter((x) => !SUMMARY_CHECKS.includes(x))
  return {
    passed: failedList.length === 0,
    published: failedList.length === 0,
    failed: failedList,
    unknown,
    checks: [...SUMMARY_CHECKS],
  }
}

/** 作业上限校验（§5.5 三条上限） */
export function withinJobLimit(job, count) {
  const j = CONSOLIDATION_JOBS[job]
  if (!j) throw new Error(`未定义的巩固作业：${job}`)
  return Number(count) <= j.maxItems
}
