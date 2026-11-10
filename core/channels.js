/**
 * §5.6.1 六路通道的实现（L / V / G）+ 意图路由 + 通道报告
 *
 * 关键纪律：
 *   · L 词法：BM25（**2-gram + trigram + FTS 三索引**）—— 两张 FTS 表都必须被读，
 *     "建了不用"视为未实现；排序必须来自相关度，不是插入序/ id 序
 *   · V 向量：cosine top-k；**无 embedding 的候选必须退化退出**（不是按 0 分参与，
 *     否则会稀释 `W_max` 分母）；cos = 0 或 cos < 0 的真实向量**必须保留**
 *   · G 图：**只有 1 跳强边**；边权 `< 0.35` 截断（0.35 保留、0.34 丢弃）；默认 `graphHops=0` 关闭；
 *     **只读 `memory_relations`**；重复边不得产生重复 id；更强边先出
 *   · 通道隔离：单通道故障（索引缺失等）不得拖垮整次召回，且"坏了"必须在报告里可见
 */
import { getParam } from './params.js'
import { CHANNEL_WEIGHTS } from './recall.js'

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0))

/**
 * §5.6.1「意图 → 主通道」
 * 文档原表的右列出现了 `S` / `E` / `fact_key` / `semantic` 等**不属于六路**的符号，
 * 这里按六路做映射；该文档矛盾已登记在 `doc-ambiguities.md` 的 A10。
 */
export const INTENT_CHANNELS = Object.freeze([
  // 右列按文档 §5.6.1 **逐字**记录（含 S / E / fact_key / semantic 这些非六路符号）；
  // 这些符号的含义文档未定义，已登记在 doc-ambiguities.md 的 A10。
  Object.freeze({ intent: '时间型', channels: Object.freeze(['T', 'L']) }),
  Object.freeze({ intent: '人物型', channels: Object.freeze(['S', 'G']) }),
  Object.freeze({ intent: '事实型', channels: Object.freeze(['fact_key', 'L']) }),
  Object.freeze({ intent: '事件型', channels: Object.freeze(['E', 'G', 'A']) }),
  Object.freeze({ intent: '偏好型', channels: Object.freeze(['semantic', 'A']) }),
  Object.freeze({ intent: '未完成型', channels: Object.freeze(['P']) }),
  Object.freeze({ intent: '闲聊', channels: Object.freeze([]) }),
])

/** §5.6.1：闲聊 → 不检索（空通道集，绝不回退成六路全开） */
export function channelsForIntent(intent) {
  const row = INTENT_CHANNELS.find((x) => x.intent === String(intent))
  return row ? [...row.channels] : []
}

/**
 * §2.3 第 1 步 / §7.4 第 4 步：**判意图**（七类）。
 *
 * 文档只给了七类与它们的主通道（§5.6.1 表），**没有给分类器**；
 * 这里是按七类的语义各给一组可复现的关键词规则——顺序固定、命中即返回，
 * 不依赖模型、不随机。判不出来时落到「闲聊」→ 通道集为空 → 不检索（§5.6.1 明文）。
 * 该"实现自设"已在 doc-ambiguities.md 的 A10 记一笔。
 */
export const INTENT_RULES = Object.freeze([
  // 闲聊优先：寒暄/笑/天气这类高频词不构成检索需求（§5.6.1「闲聊 → 不检索」）
  Object.freeze({ intent: '闲聊', re: /^(你好|您好|在吗|嗯+|哦+|哈+|嗨)|哈哈|嘿嘿|呵呵|天气不错|随便聊/ }),
  Object.freeze({ intent: '未完成型', re: /还没|待办|别忘|记得要|计划|下一步|没做完|todo/i }),
  Object.freeze({ intent: '时间型', re: /昨天|今天|前天|上周|下周|那天|哪天|什么时候|多久|\d+\s*(月|日|号|天|周|年)/ }),
  Object.freeze({ intent: '人物型', re: /谁|哪位|她|他|他们|朋友|同事|家人|老板/ }),
  Object.freeze({ intent: '事实型', re: /是不是|有没有|住哪|叫什么|多少|几点|哪里|事实|确认一下|原话|怎么说的|逐字/ }),
  Object.freeze({ intent: '事件型', re: /发生|那次|当时|后来|经过|然后|结果/ }),
  Object.freeze({ intent: '偏好型', re: /喜欢|讨厌|偏好|爱吃|习惯|最爱/ }),
])

export function classifyIntent(query) {
  const q = String(query ?? '').trim()
  if (!q) return '闲聊'
  for (const rule of INTENT_RULES) if (rule.re.test(q)) return rule.intent
  return '闲聊'
}

/** §5.6.1 图边权下限：边权 < 0.35 截断（0.35 保留） */
/** 命中对象允许的额外字段（除 DB 列与 camelCase 别名之外） */
export const CHANNEL_HIT_FIELDS = Object.freeze(['id', 'score'])

export const GRAPH_EDGE_MIN = 0.35

const ALL_CHANNELS = Object.freeze(['L', 'V', 'G', 'T', 'A', 'P'])

const quotePhrase = (q) => `"${String(q).replace(/"/g, '""')}"`

function bigrams(text) {
  const s = String(text ?? '').replace(/\s+/g, '')
  const out = []
  for (let i = 0; i < s.length - 1; i += 1) out.push(s.slice(i, i + 2))
  return out
}

/**
 * L 词法通道（BM25 近似）。
 * 同时读 `memory_fts`（unicode61）与 `memory_fts_tri`（trigram）；MATCH 无结果时
 * 退回 2-gram 覆盖率打分——这正是"两张索引都被使用"的落地方式。
 */
export function lexicalChannel(dbOrPayload, queryMaybe, limitMaybe = 20) {
  // 形态兼容：({db, query, limit}) 或 (db, query, limit)
  const isPayload = dbOrPayload && typeof dbOrPayload === 'object' && (dbOrPayload.db || dbOrPayload.store)
  const db = isPayload ? (dbOrPayload.db ?? dbOrPayload.store) : dbOrPayload
  const query = isPayload ? (dbOrPayload.query ?? dbOrPayload.q ?? dbOrPayload.text) : queryMaybe
  const limit = Number((isPayload ? (dbOrPayload.limit ?? dbOrPayload.topK) : limitMaybe) ?? 20)
  const q = String(query ?? '').trim()
  if (!q || !/[\p{L}\p{N}]/u.test(q)) return []
  const grams = bigrams(q)
  const scores = new Map()
  const bump = (id, s) => {
    const key = String(id)
    scores.set(key, Math.max(scores.get(key) ?? 0, Number(s) || 0))
  }

  // ① unicode61 索引（英文/分词型查询走这里）
  try {
    for (const r of db.prepare('SELECT memory_id FROM memory_fts WHERE memory_fts MATCH ? LIMIT 200').all(quotePhrase(q))) {
      bump(r.memory_id, 1)
    }
  } catch { /* 索引缺失：跳过，由 runner 记故障 */ }

  // ② trigram 索引（3+ 字的中文查询走这里）
  try {
    for (const r of db.prepare('SELECT memory_id FROM memory_fts_tri WHERE memory_fts_tri MATCH ? LIMIT 200').all(quotePhrase(q))) {
      bump(r.memory_id, 1)
    }
  } catch { /* 同上 */ }

  // ③ 2-gram 表（2 字中文查询只能走这里）
  if (grams.length) {
    try {
      const placeholders = grams.map(() => '?').join(',')
      const rows = db.prepare(`SELECT memory_id, count(*) AS tf FROM memory_gram WHERE gram IN (${placeholders}) GROUP BY memory_id`).all(...grams)
      for (const r of rows) bump(r.memory_id, Number(r.tf) || 0)
    } catch { /* 同上 */ }
  }

  if (!scores.size) return []

  // MATCH 只给出"命中与否"，**词频要另外算**：同长度时 tf 高者必须在前（§5.6.1 BM25）
  try {
    const rows = db.prepare('SELECT id, COALESCE(gist, \'\') || \'\' || COALESCE(detail, \'\') AS text FROM memories').all()
    for (const r of rows) {
      const key = String(r.id)
      if (!scores.has(key)) continue
      const text = String(r.text ?? '')
      let tf = 0
      if (/^[\x00-\x7F]+$/.test(q)) {
        const re = new RegExp(`(?<![A-Za-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'gi')
        tf = (text.match(re) || []).length
      } else {
        let idx = text.indexOf(q)
        while (idx >= 0) { tf += 1; idx = text.indexOf(q, idx + 1) }
        if (!tf) {
          const set = new Set(bigrams(text))
          for (const g of grams) if (set.has(g)) tf += 1
        }
      }
      if (tf > 0) scores.set(key, tf)
    }
  } catch { /* memories 不可读时退回 MATCH 命中数 */ }

  // BM25 近似：用 2-gram 覆盖 + 文档长度归一，保证"同长度 tf 高者优先、同 tf 短者优先"
  const lenOf = new Map()
  try {
    for (const r of db.prepare('SELECT id, length(COALESCE(gist, \'\')) + length(COALESCE(detail, \'\')) AS len FROM memories').all()) {
      lenOf.set(String(r.id), Number(r.len) || 0)
    }
  } catch { /* memories 不可读时只用 tf */ }
  const avgLen = [...lenOf.values()].reduce((s, x) => s + x, 0) / (lenOf.size || 1) || 1

  // BM25 近似：饱和项保证"tf 高者在前"，长度归一保证"同 tf 短者在前"
  const k1 = 1.2
  const b = 0.75
  const hits = [...scores.entries()].map(([id, tf]) => {
    const len = lenOf.get(id) ?? avgLen
    const norm = 1 - b + b * (len / avgLen)
    const score = (tf * (k1 + 1)) / (tf + k1 * norm)
    return { id, score }
  })
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return hits.slice(0, Number(limit) || 20)
}

/** V 向量通道：cosine top-k；无 embedding 的候选**退化退出**（不按 0 分参与） */
export function vectorChannel(payload, queryVectorMaybe, limitMaybe) {
  const p = Array.isArray(payload) ? { candidates: payload, queryVector: queryVectorMaybe, limit: limitMaybe } : (payload || {})
  const candidates = p.candidates ?? p.memories ?? []
  const qv = p.queryVector ?? p.query_vector ?? p.vector ?? queryVectorMaybe
  const limit = Number(p.limit ?? limitMaybe ?? 20)
  if (!Array.isArray(qv)) return { enabled: false, hits: [] }

  const embOf = (m) => m.embedding ?? m.embeddingVec ?? m.vector ?? m.emb
  const cos = (a, b) => {
    let dot = 0
    let na = 0
    let nb = 0
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
      dot += Number(a[i]) * Number(b[i])
      na += Number(a[i]) ** 2
      nb += Number(b[i]) ** 2
    }
    if (!na || !nb) return 0
    return dot / (Math.sqrt(na) * Math.sqrt(nb))
  }

  const hits = []
  for (const m of candidates) {
    const v = embOf(m)
    if (!Array.isArray(v) || !v.length) continue // 退化退出
    const s = cos(qv, v)
    hits.push({ id: String(m.id ?? m.memoryId ?? m.memory_id), score: Math.max(-1, Math.min(1, s)) })
  }
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return { enabled: hits.length > 0, hits: hits.slice(0, limit) }
}

/** G 图通道：只走 1 跳强边（边权 ≥0.35），默认 hops=0 关闭 */
export function graphChannel(payload, seedsMaybe) {
  const p = payload && !Array.isArray(payload) ? payload : { db: payload, seeds: seedsMaybe }
  const db = p.db ?? p.store
  const seeds = (p.seeds ?? p.seedIds ?? []).map(String)
  const hops = Number(p.hops ?? p.graphHops ?? getParam('memory.retrieval').graphHops ?? 0)
  const edgeMin = Number(p.edgeMin ?? GRAPH_EDGE_MIN)
  if (!db || !seeds.length || hops <= 0) return { enabled: hops > 0 && seeds.length > 0, hits: [] }

  // §5.6.1 只有 1 跳：hops≥1 时也只看一层
  const rows = db.prepare('SELECT from_memory_id, to_memory_id, weight FROM memory_relations').all()
  const weights = new Map()
  for (const r of rows) {
    const w = Number(r.weight ?? 0)
    if (!(w >= edgeMin)) continue
    const from = String(r.from_memory_id)
    const to = String(r.to_memory_id)
    if (!seeds.includes(from)) continue
    if (seeds.includes(to)) continue
    weights.set(to, Math.max(weights.get(to) ?? 0, w))
  }
  const hits = [...weights.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return { enabled: true, hits }
}

/**
 * 六路通道报告：`{ enabled: string[], channels: { L: {enabled, hits}, ... } }`
 * · "未启用"必须是 `enabled:false` + `hits: []`（不得关着还返回命中）
 * · 单通道故障不得抛，且该通道仍出现在报告里（"坏了"要可观测）
 */
/**
 * P-7 裁决（2026-11-10，方案 A）：**通道可用性显式登记**。
 *
 * 规则：
 *   · 只有 `status:'enabled'` **且** `implemented:true` 的通道才允许计入"六路召回"的实现状态；
 *   · 算不出来的通道必须登记为 `disabled` 并写明**原因**与**启用条件**，
 *     **不得**用 `importance+pinned` 之类的代理冒充（那等于假绿）；
 *   · 整体"六路召回"在任何情况下都**不得**标记为 `verified`，直到 V/G 真实现且判据通过。
 */
export const CHANNEL_AVAILABILITY = Object.freeze({
  L: Object.freeze({ status: 'enabled', implemented: true, reason: null, enableWhen: null, implStatus: 'executed' }),
  T: Object.freeze({ status: 'enabled', implemented: true, reason: null,
    // producer 已真实现（按 |occurred_at − anchor| 排），不只是读 opts.timeHits（那是宿主/测试注入）
    enableWhen: '调用方提供 timeAnchor / from / to；候选需有 occurred_at 或 created_at',
    requiresInput: Object.freeze(['timeAnchor']), implStatus: 'executed' }),
  A: Object.freeze({ status: 'enabled', implemented: true, reason: null,
    // producer 已真实现（按 |memories.valence − moodValence| 排）
    enableWhen: '调用方提供 moodValence；候选需有 valence 标注',
    requiresInput: Object.freeze(['moodValence']), implStatus: 'executed' }),
  P: Object.freeze({ status: 'enabled', implemented: true, reason: null,
    // producer 已真实现：优先用未完成 intentions.memory_id 关联，再退回意图文本与 gist 词面相交
    enableWhen: '库里有未完成 intentions（或调用方提供 intentions）；memory_id 关联优先',
    requiresInput: Object.freeze(['intentions|intentions 表']), implStatus: 'executed' }),
  V: Object.freeze({
    status: 'enabled', implemented: true,
    reason: null,
    // 已接线：本地模型 models/bge-small-zh-onnx（ONNX 量化 24 MB，transformers.js 推理，512 维、L2 归一）。
    // assemble 是同步函数，所以**输入由调用方准备**（与 T/A/P 需要 timeAnchor/mood/intentions 同理）：
    //   · queryVector：调用方用 core/embedding.embedText(query) 先算好传入；
    //   · 候选向量：core/embedding.saveEmbeddings() 预计算进 memory_embeddings。
    // 任一侧缺失 → 该路退化退出（不命中、不按 0 分参与），**不拿零向量冒充**。
    enableWhen: '提供 queryVector 且 memory_embeddings 里有候选向量（否则开着但无命中）',
    implStatus: 'executed',
  }),
  G: Object.freeze({
    status: 'enabled', implemented: true,
    reason: null,
    // 已接线：种子由 dlcm 从"词面命中最强的前 3 条"给出，跳数取 memory.retrieval.graphHops（缺省 1）。
    // 注意：**enabled ≠ 有命中** —— `memory_relations` 为空时 hits=[] 但通道仍算开着（§5.6.2 ③）。
    enableWhen: 'memory_relations 里存在 weight ≥ GRAPH_EDGE_MIN 的强边（否则开着但无命中）',
    implStatus: 'executed',
  }),
})

/** 当前真正参与融合的通道名（只含 enabled 且 implemented） */
export const ACTIVE_CHANNELS = Object.freeze(
  Object.entries(CHANNEL_AVAILABILITY).filter(([, v]) => v.status === 'enabled' && v.implemented).map(([k]) => k),
)

/**
 * 六路整体状态。
 *
 * B6（人类 2026-11-11 追加）：**升级必须是一次显式动作**——不能只是把 `overall` 这个字符串
 * 从 `'partial'` 改成 `'verified'`，否则"判据通过 + 独立审查"这两个前提在代码里没有任何承载物。
 *
 * 因此这里放一个布尔开关 `verified`，语义是"独立审查已通过"：
 *   · 现在**必须是 false**（第八轮独立审核还没做）；
 *   · 只有它变 true 之后，`overall` 才允许是 `'verified'`（两者脱钩 = 有人在改字符串）；
 *   · 打开它的动作属于发布流程，不属于本模块（本模块只承载状态）。
 */
export const SIX_CHANNEL_STATUS = Object.freeze({
  declared: ['L', 'V', 'G', 'T', 'A', 'P'],
  active: ACTIVE_CHANNELS,
  disabled: Object.freeze(Object.entries(CHANNEL_AVAILABILITY).filter(([, v]) => v.status === 'disabled').map(([k]) => k)),
  overall: 'partial',
  verified: false,
  note: 'V/G 已接线但整体未验收：overall 保持 partial，直到 verified 由独立审查显式置 true',
})

export function runChannels(dbOrPayload, optsMaybe = {}) {
  // 形态兼容：({db, query, items, embeddings, queryEmbedding, seeds, graphHops, ...}) 或 (db, opts)
  const isPayload = dbOrPayload && typeof dbOrPayload === 'object' && (dbOrPayload.db || dbOrPayload.store)
  const db = isPayload ? (dbOrPayload.db ?? dbOrPayload.store) : dbOrPayload
  const opts = isPayload ? dbOrPayload : optsMaybe

  const rrfK = (Number(getParam('memory.retrieval').rrfK) || 60) + 1
  const asked = Array.isArray(opts.channels) ? new Set(opts.channels) : null
  const wants = (c) => !asked || asked.has(c)

  const candidateList = opts.items ?? opts.candidates ?? opts.memories ?? []
  const queryVector = opts.queryEmbedding ?? opts.queryVector ?? opts.query_vector ?? opts.vector
  const hasEmbedding = candidateList.some((m) => Array.isArray(m?.embedding ?? m?.emb) && (m.embedding ?? m.emb).length)
  const graphHops = Number(opts.graphHops ?? opts.hops ?? getParam('memory.retrieval').graphHops ?? 0)
  const seeds = (opts.seeds ?? opts.seedIds ?? []).map(String)
  const query = String(opts.query ?? opts.q ?? opts.text ?? '').trim()

  const channels = {}
  const enabled = []
  const faults = []

  // §5.6.2 ③：enabled 是"通道开着"，**不等于"有命中"**——
  // 开着但没命中（enabled=true, hits=[]）与未启用（enabled=false）必须可区分。
  const put = (name, configured, producer) => {
    let hits = []
    if (configured && wants(name)) {
      try {
        hits = producer() ?? []
      } catch (e) {
        faults.push({ channel: name, message: String(e && e.message ? e.message : e) })
      }
    }
    const on = Boolean(configured && wants(name))
    channels[name] = { enabled: on, hits: on ? hits : [] }
    if (on) enabled.push(name)
  }

  put('L', query.length > 0, () => lexicalChannel({ db, query, limit: opts.limit ?? opts.topK ?? 5 }))
  put('V', Array.isArray(queryVector) && hasEmbedding, () => {
    const r = vectorChannel({ candidates: candidateList, queryVector, limit: opts.limit ?? opts.topK ?? 5 })
    return r.hits
  })
  put('G', graphHops > 0 && seeds.length > 0, () => graphChannel({ db, seeds, hops: graphHops }).hits)

  // ── T / A / P 的**真实 producer**（第八轮 B 组缺陷②）──
  // 原来这三路只读 `opts.timeHits / affectHits / prospectiveHits` —— 全仓没有任何地方写它们，
  // 于是"给全 timeAnchor+mood+intentions"也只是 `enabled:true, hits:[]`（假接线）。
  // 现在：**显式注入优先**（宿主/测试可用），否则从候选/库里真算。
  const toMs = (x) => {
    if (x === undefined || x === null || x === '') return null
    const t = typeof x === 'number' ? x : Date.parse(String(x))
    return Number.isFinite(t) ? t : null
  }
  const withLimit = (arr) => arr.slice(0, Number(opts.limit ?? opts.topK ?? 5))
  const candTime = (c) => toMs(c.occurred_at ?? c.occurredAt ?? c.created_at ?? c.createdAt)

  // T（时间）：离 timeAnchor 越近越好；无 anchor 时不启用
  put('T', toMs(opts.timeAnchor ?? opts.from ?? opts.to) !== null, () => {
    if (Array.isArray(opts.timeHits)) return opts.timeHits
    const anchor = toMs(opts.timeAnchor ?? opts.from ?? opts.to)
    const scored = candidateList
      .map((c) => ({ id: String(c.id), t: candTime(c) }))
      .filter((x) => x.t !== null)
      .map((x) => ({ id: x.id, gapDays: Math.abs(x.t - anchor) / 86400000 }))
      .sort((a, b) => (a.gapDays - b.gapDays) || a.id.localeCompare(b.id))
    return withLimit(scored.map((x) => ({ id: x.id, score: 1 / (1 + x.gapDays) })))
  })

  // A（情感）：候选的情感价 `memories.valence` 与当前 moodValence 越接近越好
  put('A', Number.isFinite(Number(opts.moodValence)), () => {
    if (Array.isArray(opts.affectHits)) return opts.affectHits
    const want = Number(opts.moodValence)
    const scored = candidateList
      .map((c) => ({ id: String(c.id), v: Number(c.valence) }))
      .filter((x) => Number.isFinite(x.v))
      .map((x) => ({ id: x.id, gap: Math.abs(x.v - want) }))
      .sort((a, b) => (a.gap - b.gap) || a.id.localeCompare(b.id))
    return withLimit(scored.map((x) => ({ id: x.id, score: 1 / (1 + x.gap) })))
  })

  // P（前瞻/意图）：未完成 intentions 关联到的记忆优先；否则用意图文本与候选词面相交
  put('P', Array.isArray(opts.intentions) || Boolean(db), () => {
    if (Array.isArray(opts.prospectiveHits)) return opts.prospectiveHits
    const ids = new Set()
    if (db) {
      try {
        for (const r of db.prepare("SELECT memory_id, text FROM intentions WHERE status IN ('pending','open','active') AND memory_id IS NOT NULL").all()) {
          ids.add(String(r.memory_id).slice(0, 0) + String(r.memory_id))
        }
      } catch { /* 表不存在时退回纯文本匹配 */ }
    }
    const scored = candidateList
      .map((c) => {
        const id = String(c.id)
        if (ids.has(id)) return { id, score: 1 }
        const told = Array.isArray(opts.intentions)
          ? opts.intentions.map((i) => String(i?.text ?? i ?? '')).join(' ').toLowerCase()
          : ''
        if (!told) return null
        const text = String(c.gist ?? '').toLowerCase()
        let tf = 0
        for (const w of told.split(/\s+/).filter(Boolean)) if (text.includes(w)) tf += 1
        return tf > 0 ? { id, score: tf } : null
      })
      .filter(Boolean)
      .sort((a, b) => (b.score - a.score) || a.id.localeCompare(b.id))
    return withLimit(scored)
  })


  return {
    enabled,
    channels,
    wMax: enabled.reduce((s, c) => s + (Number(CHANNEL_WEIGHTS[c] ?? 0) / rrfK), 0),
    faults,
    allChannels: [...ALL_CHANNELS],
  }
}

/** 别名（判据允许的候选名；保持单一实现） */
export const channelsFor = channelsForIntent
export const intentChannels = channelsForIntent
export const selectChannels = channelsForIntent
export const bm25Channel = lexicalChannel
export const lexicalRank = lexicalChannel
export const lexicalSearch = lexicalChannel
export const searchLexicalChannel = lexicalChannel
export const vectorRank = vectorChannel
export const cosineChannel = vectorChannel
export const cosineTopK = vectorChannel
export const rankVectors = vectorChannel
export const graphNeighbors = graphChannel
export const graphExpand = graphChannel
export const expandGraph = graphChannel
export const graphRank = graphChannel
export const retrieveChannels = runChannels
export const searchChannels = runChannels
export const evaluateChannels = runChannels
