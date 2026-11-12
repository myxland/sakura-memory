/**
 * §6.6 自我声称的证据：**关联性校验 + 有效性校验 + 派生计数**（裁决 R8-2，2026-11-10）。
 *
 * 人类裁决要点（原文摘）：
 *   · evidence_refs 存可追溯记忆引用（JSON 数组，元素至少含 memory_id）；
 *   · evidence_count = count(distinct memory_id)，**派生**，不是独立事实来源；
 *   · 重复引用去重；**无关证据不得计入**（必须过与 claim 的关联性校验）；
 *   · 引用指向不存在/已删除/不可访问的记忆 → 不计入；
 *   · 空/重复/无效/关联性不通过 → 都不能激活；
 *   · **不得**写入时算一次就永久相信 —— 激活时按当前有效引用重算。
 *   · distinct memory_id 只证明"来源不同"，**不能代替关联性**：两者是两个独立验收条件。
 *
 * 本模块只做纯计算与查询，不写库（写库在 api.js 的 encode/maintain 里）。
 */

/** 规范化：全角→半角、去标点/符号/空白、小写（与 claim 的文本规范化同一套口径） */
export function normalizeText(s) {
  return String(s ?? '')
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase()
}

/**
 * 分词：CJK 用**二元组**（中文无空格，bigram 是最稳的确定性近似），
 * 拉丁/数字用词块。返回去重后的 token 集合数组。
 */
export function tokensOf(text) {
  const t = normalizeText(text)
  const out = new Set()
  // 连续 CJK 段 → bigram（长度 1 时用单字）
  for (const seg of t.match(/[\u4e00-\u9fff]+/g) ?? []) {
    if (seg.length === 1) out.add(seg)
    for (let i = 0; i + 1 < seg.length; i += 1) out.add(seg.slice(i, i + 2))
  }
  // 拉丁/数字
  for (const w of t.match(/[a-z0-9]+/g) ?? []) out.add(w)
  return [...out]
}

/**
 * 关联性判定（确定性、可复算）：claim 的 token 有多少比例出现在记忆文本里。
 * 阈值 0.5：**claim 里过半的语义片段必须在证据里出现**，否则视为"无关证据"。
 * 这不是语义相似度模型——它是"可复算的下界"，宁可严一点（判据作者要求"关联性不能用去重代替"）。
 */
/**
 * ⚠️ 裁决 R8-5（2026-11-10）：**0.5 不是正式阈值**，只是**实验参数**。
 *   · 正式口径：关联性**必须通过**，但第一版不规定"未经验证的固定数值阈值"；
 *   · 0.5 保留为实验值、记录测试结果，**不得作为正式验收依据**（判据不得把它当设计规定）；
 *   · 证据**数量**阈值（≥3 条）与关联性阈值是**两种不同规则**，不得互相替代；
 *   · 后续用标注样本 + 误激活率 / 漏激活率 / 边界案例校准后，再提交正式裁决。
 * 因此这里导出的是"实验默认值"，名字里带 EXPERIMENTAL，避免被当成文档口径引用。
 */
export const RELEVANCE_MIN_RATIO_EXPERIMENTAL = 0.5

export function relevanceOf(claimText, memoryText, { minRatio = RELEVANCE_MIN_RATIO_EXPERIMENTAL } = {}) {
  const claim = tokensOf(claimText)
  if (claim.length === 0) return { ok: false, ratio: 0, hit: [], need: 0 }
  const mem = new Set(tokensOf(memoryText))
  const hit = claim.filter((t) => mem.has(t))
  const ratio = hit.length / claim.length
  return { ok: ratio >= minRatio, ratio: Number(ratio.toFixed(4)), hit, need: claim.length }
}

/**
 * 记忆是否"当前有效证据"（存在、未删除、未被取代、可访问）。
 *
 * 可达状态说明（判据作者 T-12d 实测）：`schema.sql` 的 `memories.status` CHECK 只允许
 * `candidate / active / dormant / superseded / archived / deleted` ——
 * `forgotten / tombstoned / quarantined` **原生写不进去**（被拒候选进 `quarantine` 表）。
 * 因此这里：
 *   · 有效：active / dormant / archived（归档仍保留原文，可作证据）
 *   · 无效：deleted（已删）、superseded（已被纠正，内容过时，不得当证据）、candidate（尚未成立）
 *   · 其余三个名字保留在判断里（防御性），但**不可达**，不得据此宣称"覆盖了四态"。
 */
export function refValidityOf(db, memoryId) {
  try {
    const row = db.prepare('SELECT id, status, gist, detail FROM memories WHERE id = ?').get(String(memoryId))
    if (!row) return { ok: false, reason: 'MEMORY_NOT_FOUND' }
    const status = String(row.status ?? '')
    if (status === 'deleted' || status === 'forgotten' || status === 'tombstoned') {
      return { ok: false, reason: `MEMORY_${status.toUpperCase()}` }
    }
    if (status === 'quarantined') return { ok: false, reason: 'MEMORY_QUARANTINED' }
    // superseded：原内容已被纠正覆盖 —— 拿它当证据等于用旧事实支撑新声称
    if (status === 'superseded') return { ok: false, reason: 'MEMORY_SUPERSEDED' }
    if (status === 'candidate') return { ok: false, reason: 'MEMORY_CANDIDATE' }
    return { ok: true, row }
  } catch {
    return { ok: false, reason: 'MEMORY_UNREADABLE' }
  }
}

/**
 * 按 refs **重算**有效证据（激活时用这个，不信任 evidence_count 历史值）。
 * @returns {{ valid: object[], invalid: object[], distinctMemoryIds: string[], count: number }}
 */
export function deriveEvidence(db, claimText, refs = [], { minRatio = RELEVANCE_MIN_RATIO_EXPERIMENTAL } = {}) {
  const list = Array.isArray(refs) ? refs : []
  const valid = []
  const invalid = []
  const seen = new Set()      // 已计入的**有效**引用（决定 count）
  const seenAny = new Set()   // 已出现过的引用（不论有效与否，决定"是否重复"）
  for (const r of list) {
    const mid = String(r?.memory_id ?? r?.memoryId ?? r?.id ?? '')
    if (!mid) { invalid.push({ memory_id: null, reason: 'EMPTY_REF' }); continue }
    // 重复判定要**先于**有效性判定：否则"重复的无效引用"会被报成两条 IRRELEVANT_EVIDENCE/其他原因，
    // 把"这条其实是重复提交"的信息丢掉（判据作者实测的诊断精度问题）。
    if (seenAny.has(mid)) { invalid.push({ memory_id: mid, reason: 'DUPLICATE_REF' }); continue }
    seenAny.add(mid)
    const v = refValidityOf(db, mid)
    if (!v.ok) { invalid.push({ memory_id: mid, reason: v.reason }); continue }
    const rel = relevanceOf(claimText, `${v.row.gist ?? ''}\n${v.row.detail ?? ''}`, { minRatio })
    if (!rel.ok) {
      invalid.push({ memory_id: mid, reason: 'IRRELEVANT_EVIDENCE', ratio: rel.ratio })
      continue
    }
    seen.add(mid)
    valid.push({ memory_id: mid, at: r?.at ?? null, relevance: rel.ratio })
  }
  return { valid, invalid, distinctMemoryIds: [...seen], count: seen.size }
}
/**
 * 裁决 R8-8（2026-11-10，方案 2）：`evidence_refs` **不再只是"有效证据集合"**，
 * 而是**引用尝试记录**：每次尝试都留存，带状态、原因、首次/最近检查时间与**状态历史**。
 *
 * 理由（人类原文）：记忆被删除时若直接丢弃引用 → 恢复后系统不知道曾引用过、maintain 无法重评、
 * 也无法审计"当初为什么没计入"。仅存有效引用牺牲了**可恢复性**与**可审计性**。
 *
 * 状态表（是否计入 evidence_count 见最后一项）：
 *   valid       引用有效且关联性通过       → **计入**
 *   irrelevant  记忆存在但关联性不通过     → 不计入
 *   boundary    关联性不确定               → 不计入
 *   unavailable 记忆已删除或暂不可访问     → 不计入
 *   invalid     引用本身无效（不存在/空）   → 不计入
 *
 * 计数规则：count(distinct memory_id) WHERE status === 'valid'。
 * 历史约束：状态变化**只能追加** status_history，**不得覆盖**原来的拒绝原因；
 *           重复 maintain 且状态未变时**不追加**历史（幂等）。
 */
export const REF_STATUS = Object.freeze({
  VALID: 'valid',
  IRRELEVANT: 'irrelevant',
  // 三态决策（裁决 A-1/X-02）：uncertain = 有关联但不足以可靠判断支持/不支持。
  // ⚠️ 算法状态名是 uncertain；人工标签名是 boundary —— **两者建立映射，不可混为一谈**。
  UNCERTAIN: 'uncertain',
  /** 正文不可读/缺失/损坏 → 无法形成可评估事实（E-3：从对应指标分母排除并记原因） */
  NOT_EVALUABLE: 'not_evaluable',
  /** @deprecated 历史别名（v2 时期使用），读取时等价于 uncertin，仅用于兼容旧数据 */
  BOUNDARY: 'boundary',
  UNAVAILABLE: 'unavailable',
  INVALID: 'invalid',
})

/** uncertain 的**原因码**（A-1/X-02：必须说明"为什么不能可靠二值判断"，不得只记一个笼统 uncertain） */
export const UNCERTAIN_REASON = Object.freeze({
  DIRECTION_MISSING: 'direction_missing',
  DIRECTION_CONFLICT: 'direction_conflict',   // 方向明确相反（X-01：不得判 valid）
  SCOPE_INSUFFICIENT: 'scope_insufficient',
  MIXED_EVIDENCE: 'mixed_evidence',
  UNRESOLVED_CONTRADICTION: 'unresolved_contradiction',
  SOURCE_UNCERTAIN: 'source_uncertain',
  INSUFFICIENT_EVIDENCE: 'insufficient_evidence',
  TIME_WINDOW_MISMATCH: 'time_window_mismatch',   // R1-15：方向/词面均一致，但相对时间窗互斥
  CONTENT_INCOMPLETE: 'content_incomplete',       // R3-14：内容完整性/事实身份无法确认（A-100 情形③）
})

/** 实验参数（A-1）：lo/hi **不批准任何具体数值**，这里只给占位默认，改名不得当正式阈值 */
/** 关联性算法版本（A-151：显式重评必须记录算法版本） */
export const RELEVANCE_ALGORITHM_VERSION = 'bigram-coverage-v1'

export const RELEVANCE_LOWER_BOUND_EXPERIMENTAL = 0.35
export const RELEVANCE_UPPER_BOUND_EXPERIMENTAL = 0.6

/**
 * 事实关系检查（三态决策的**第 1 层**，先于相似度）：
 *   · 方向：识别"我陪她 / 她陪我 / 陪我 / 陪她"这类主体-客体关系；
 *     主张与证据方向**明确相反** → conflict；证据**缺方向信息** → missing；
 *   · 作用域：主张带 scope（有界）时，证据的 context_category 必须落在 scope 覆盖内，
 *     否则 scope_insufficient（不得仅凭词面相似判 valid）。
 * 这是**规则层**，能力有限：它只能识别显式方向词与显式 context_category，
 * 不做语义推理 —— 识别不到的按"缺失"处理（保守，不猜）。
 */
export function directionOf(text) {
  const s = String(text ?? '')
  // 优先匹配"A 陪 B"结构；A/B 用代词或"他/她/我/你"
  // R1-09（1.7.1）：施事可带状语（"我每天都陪她" / "他很少陪她"）—— 主体与动词之间允许少量修饰词
  const m = s.match(/(我|她|他|你|对方)[^，。；、,;！？!?\s]{0,6}陪(我|她|他|你|对方)/)
  if (m) return { from: m[1], to: m[2] }
  if (/(陪我|陪她|陪他)/.test(s)) return { from: null, to: s.includes('陪我') ? '我' : (s.includes('陪她') ? '她' : '他') }
  if (/(我陪|她陪|他陪)/.test(s)) return { from: s.includes('我陪') ? '我' : (s.includes('她陪') ? '她' : '他'), to: null }
  return null
}

export function directionRelation(claimText, memoryText) {
  const a = directionOf(claimText)
  const b = directionOf(memoryText)
  if (!a || !b) return { verdict: 'missing', claim: a, memory: b }
  const same = a.from === b.from && a.to === b.to
  if (same) return { verdict: 'same', claim: a, memory: b }
  // 主体/客体互换 = 明确相反
  const swapped = a.from === b.to && a.to === b.from
  // R1-13（A-148 ① + B-63）：**被否定**的互换（"她没有陪我去"）不是反向陈述 ——
  // 否定说明该行为没发生，方向关系无法可靠判断，不得因命中否定词就判 opposite。
  if (swapped) {
    const negatedSwap = /(没|没有|未|不|别|从未|从没).{0,4}陪/.test(String(memoryText ?? ''))
    if (negatedSwap) return { verdict: 'missing', claim: a, memory: b, why: 'negated_swap' }
    return { verdict: 'conflict', claim: a, memory: b }
  }
  // R1-09：施事不同（他 vs 我）→ 该证据不是对**同一主体的同一行为**的陈述 →
  // 既不 same（1.7.1 要求同一施事），也不 conflict（不是相反，见 A-150 ①）→ missing
  if (a.from && b.from && a.from !== b.from && a.to === b.to) {
    return { verdict: 'missing', claim: a, memory: b, why: 'subject_mismatch' }
  }
  return { verdict: 'unknown', claim: a, memory: b }
}

/** 主张作用域是否覆盖证据 domain（有界主张才检查） */
export function scopeCovers(claimScope, contextCategory) {
  const scope = String(claimScope ?? '').trim()
  if (!scope) return { bounded: false, covered: true }
  const cat = String(contextCategory ?? '').trim()
  if (!cat) return { bounded: true, covered: false }   // 有界主张但证据无 domain → 无法确认覆盖
  const scopeTokens = new Set(tokensOf(scope))
  const catTokens = tokensOf(cat)
  const hit = catTokens.filter((t) => scopeTokens.has(t))
  return { bounded: true, covered: hit.length > 0 }
}

/** 把记忆正文切成事实片段（按中文/英文标点与换行） */
export function fragmentsOf(text) {
  return String(text ?? '').split(/[，。；、,;.!?！？\n]+/).map((s) => s.trim()).filter((s) => s.length > 0)
}

// 否定/弱化**候选**表达（只负责"发现候选"，**不直接决定三态** —— 人类裁决 2026-11-10）
const NEG_MARKER_RE = /(不住在|不在|不是|没有|从来|从没|从未|并没有|毫无|没做|没去|没给|一次都没|一次也没有|零次|很少|不太|不怎么|不常|几乎不|并不|并非|并未|谈不上|算不上|不能算|不喜欢|不爱|不想|不愿|不会|不敢|不去|不陪|不帮|不觉得|不能|偶尔才)/
// "难得"不批准为**无条件**否定标记（可表"罕见"，也可表"难能可贵"）→ 只在同时出现频率词时才作候选
const WEAK_FREQ_RE = /(难得)/

/** R1-15（B-54 + 1.9.1 S2）：相对时间词 → 互斥时段标记。
 *  只在两侧都出现**互斥**时段时才判冲突；任一侧无时间词则不判（保守）。 */
const PERIOD_TOKENS = [
  { token: 'day_before_yesterday', re: /(前天)/ },
  { token: 'yesterday', re: /(昨天|昨日)/ },
  { token: 'today', re: /(今天|今日|今晚|今早)/ },
  { token: 'tomorrow', re: /(明天|明日)/ },
  { token: 'last_week', re: /(上周|上个星期|上星期)/ },
  { token: 'this_week', re: /(本周|这周|这个星期|这星期)/ },
  { token: 'next_week', re: /(下周|下个星期|下星期)/ },
]
export function periodTokenOf(text) {
  const t = String(text ?? '')
  for (const { token, re } of PERIOD_TOKENS) if (re.test(t)) return token
  return null
}

/** 否定作用域检查：命中词表只是候选，还要看否定**作用**在什么上面（人类要求） */
export function negationScopeVerdict(claimText, fragment, wholeText = fragment) {
  const f = String(fragment ?? '')
  const claimTokens = new Set(tokensOf(claimText))
  const hitClaim = tokensOf(f).some((t) => claimTokens.has(t))
  // ① 否定的否定 / 否定"缺乏类"谓词 → 语义翻转，**不算**反向
  // ① 双否 / 否定"缺乏类"谓词 → 语义翻转（判据 RV-3 实测：不是没有 / 并不是没有 也是同一类）
  {
    // claim 自身是否含"缺乏类"否定谓词（极性判断的前提）
    const claimHasLackPredicate = /(缺乏|缺少|欠缺)/.test(String(claimText ?? ''))
    const doubleNeg = /(并不|并非|不是|不)(缺乏|缺少|欠缺|差|会不|没有|不)/.test(f)
    if (doubleNeg) {
      // 自证：主张与证据几乎同一句（如 claim「我并不缺乏耐心」vs 同句证据）→ 支持，不是反向
      if (normalizeText(claimText) === normalizeText(f)) return { adverse: false, why: 'self_assertion' }
      // claim 是肯定式（"我有耐心"）+ 证据"并不缺乏耐心" → 双否 = 语义翻转，**不算反向**
      // claim 是否定式（"我缺乏耐心"）+ 证据"并不缺乏耐心" → 证据是在**否定主张**，**算反向**
      return claimHasLackPredicate
        ? { adverse: true, why: 'negates_negative_claim' }
        : { adverse: false, why: 'double_negation_or_scope_flip' }
    }
  }

  // ② 引用/假设/转述语境 → 不当事实陈述（人类：反问、转述、假设不能直接当事实）
  if (/(如果|假如|要是|据说|听说|他说|她说|有人说|是否|难道|吗？|吗\?)/.test(f)) return { adverse: false, why: 'quoted_or_hypothetical' }
  // R2-12：「难得」的条件性候选要看**整段**（"我难得陪她散步，很少" 被逗号切成两句时，
  // 单看片段会漏掉频率语境）；同时仍要求整段触及主张关键词。
  const whole = String(wholeText ?? f) // R2-12：频率语境可能落在**同一段落的另一分句**
  const cand = NEG_MARKER_RE.test(f)
    || (WEAK_FREQ_RE.test(f) && /(很少|偶尔|频率|经常)/.test(whole))
  if (!cand) return { adverse: false, why: 'no_marker' }
  // ③ 结构上有否定标记但**够不到主张关键词** → 作用于别的分句，不算反向
  // R2-12：但**频率语境被逗号切句**时（"我难得陪她散步，很少"），片段「很少」自身不含主张关键词，
  // 却仍作用在主张的频率上 → 主张为高频、片段为低频时判反向，不因分词放过。
  if (!hitClaim) {
    const freqClaim = /(每天|天天|总是|一直|经常|常常|每晚|每周)/.test(String(claimText ?? ''))
    const freqFrag = /(很少|偶尔|不常|几乎不|难得)/.test(f)
    if (freqClaim && freqFrag) return { adverse: true, why: 'freq_scope_conflict' }
    return { adverse: false, why: 'scope_miss' }
  }
  return { adverse: true, why: 'marker_hits_claim' }
}

/**
 * 片段级事实关系（层 1 的一部分，**必须先于相似度区间**）：
 *   · mixed：同一证据内同时存在支持片段（片段自身覆盖率 >= hi）与反向片段（含否定标记且涉及主张关键词）；
 *   · contradiction：只有反向片段、且其中至少一条触及主张关键词；
 *   · none：其余。
 * 能力边界：这是**词面 + 否定词表**的规则层，不做语义推理；词表有限，识别不到按 none 处理（保守）。
 */
export function fragmentRelation(claimText, memText, { hi = RELEVANCE_UPPER_BOUND_EXPERIMENTAL } = {}) {
  const claimTokens = new Set(tokensOf(claimText))
  // R2-12：整段层面判"难得 + 频率词"同现 → 算一次反向（避免逗号切句导致漏判）
  const wholeText = String(memText ?? '')
  const rarityAdverse = WEAK_FREQ_RE.test(wholeText)
    && /(很少|偶尔|经常)/.test(wholeText)
    && tokensOf(wholeText).some((t) => claimTokens.has(t))
  let support = 0
  let dirConflict = 0
  let negation = 0
  for (const f of fragmentsOf(memText)) {
    const r = relevanceOf(claimText, f).ratio
    const d = directionRelation(claimText, f).verdict
    const neg = negationScopeVerdict(claimText, f, wholeText).adverse && !subjectMismatch(claimText, f)
    if (neg) negation += 1
    if (d === 'conflict') { dirConflict += 1; continue }
    if (r >= hi && !neg) support += 1
  }
  if (rarityAdverse) negation += 1
  // 裁决 2（2026-11-10 23:5x）：**取消"否定优先"**，按证据结构分：
  // ① 同一证据内**既有实际支持片段、又有反向片段**（含显式否定或方向相反）→ mixed_evidence
  if (support > 0 && (negation > 0 || dirConflict > 0)) return { verdict: 'mixed', support, dirConflict, negation }
  // ② 只有反向、没有支持 → 按事实关系判 irrelevant（**不得**判 mixed）
  if (support === 0 && negation > 0) return { verdict: 'adverse_only', support, dirConflict, negation }
  // ③ 只有方向相反片段 → 交给上层（E-8：irrelevant + direction_conflict）
  if (support === 0 && dirConflict > 0) return { verdict: 'conflict_only', support, dirConflict, negation }
  return { verdict: 'none', support, dirConflict, negation }
}

/** 主语是否与主张不一致（否定作用在别人身上 → 不构成对该主张的反向证据） */
export function subjectMismatch(claimText, fragment) {
  const subjOf = (s) => (/(我)/.test(s) ? '我' : (/(他)/.test(s) ? '他' : (/(她)/.test(s) ? '她' : null)))
  const a = subjOf(String(claimText ?? ''))
  const b = subjOf(String(fragment ?? ''))
  if (a && b && a !== b) return true
  // 名词主语：主张是"我…"，而片段里出现"孩子/他/她…+ 谓词"却没有"我" → 主语不覆盖
  const f = String(fragment ?? '')
  if (a === '我' && !/我/.test(f) && /(孩子|儿子|女儿|同事|朋友|家人|别人|对方|他妈|她妈|我妈)/.test(f)) return true
  return false
}


/** 人类裁决（2026-11-10 23:5x）：三个维度分开，不得挤进一个枚举 */
export const EVALUATION_STATUS = Object.freeze({ EVALUABLE: 'evaluable', NOT_EVALUABLE: 'not_evaluable' })

/** 把内部状态映射成权威三元组（decision_state / evaluation_status / status 兼容别名） */
export function toAuthoritative(status) {
  const s = String(status ?? '')
  if (s === REF_STATUS.NOT_EVALUABLE) {
    // 裁决 1：not_evaluable 时 decision_state 必须为 null，且**不得**伪装成 irrelevant/uncertain
    return { decision_state: null, evaluation_status: EVALUATION_STATUS.NOT_EVALUABLE, status: REF_STATUS.NOT_EVALUABLE }
  }
  if (s === REF_STATUS.UNAVAILABLE || s === REF_STATUS.INVALID) {
    // 引用不可用：不进入三态分类，也不算"可评估"
    return { decision_state: null, evaluation_status: EVALUATION_STATUS.NOT_EVALUABLE, status: s }
  }
  return { decision_state: s, evaluation_status: EVALUATION_STATUS.EVALUABLE, status: s }
}

/** 对外入口：在三元组（decision_state / evaluation_status / status 兼容）之上求值 */
import { normalizeContract } from './contract.js'
import { parseWindow } from './timewindow.js'
import { compareWindows } from './compare.js'

export function evaluateRef(db, claimText, memoryId, opts = {}) {
  const raw = evaluateRefRaw(db, claimText, memoryId, opts)
  const { __windowComparison, ...rest } = raw
  const out = { ...rest, ...toAuthoritative(raw.status) }
  // I1 / C-INTEGRATE-01：诊断结果**只在 __diagnostics 时**出现；默认公共形状不变
  if (opts && opts.__diagnostics === true) {
    out.contract = {
      ...normalizeContract(opts),
      windowComparison: __windowComparison ?? { executed: false, reason: '__not_evaluated' },
    }
  }
  return out
}

/** 把 refValidityOf 的失败原因映射到 v2 状态 */
function statusOfInvalidReason(reason) {
  const r = String(reason ?? '')
  if (r === 'MEMORY_NOT_FOUND' || r === 'EMPTY_REF' || r === 'MEMORY_UNREADABLE') return REF_STATUS.INVALID
  return REF_STATUS.UNAVAILABLE // deleted / forgotten / tombstoned / quarantined / superseded / candidate
}

/**
 * 重新评估**单条**引用尝试的当前状态（纯读，不写库）。
 * @returns {{ memory_id:string, status:string, reason:string|null, ratio:number|null }}
 */
function evaluateRefRaw(db, claimText, memoryId, {
  lo = RELEVANCE_LOWER_BOUND_EXPERIMENTAL,
  hi = RELEVANCE_UPPER_BOUND_EXPERIMENTAL,
  claimScope = null,
  contextCategory = null,
  sourceReliability = null,
  contentCompleteness = null,   // R3-14 / A-100 情形③：正文可读但内容完整性无法确认
  context = null,               // C-INTEGRATE-01：会话级上下文 {timezone, calendarRule}（原始字符串）
  __now = null,                 // C-INTEGRATE-01：内部逻辑时刻（来自 refreshRefs.nowAt），不读墙钟
  __diagnostics = false,        // C-INTEGRATE-01：仅用于测试/审计的诊断输出
  __requiresCompleteness = false, // D1：内部依赖声明（仅可信调用方/适配层可设；严格 === true 才生效）
} = {}) {
  const mid = String(memoryId ?? '')
  // 层 4：证据治理（可用性）
  if (!mid) return { memory_id: null, status: REF_STATUS.INVALID, reason: 'EMPTY_REF', ratio: null, decision_model: 'three_state' }
  const v = refValidityOf(db, mid)
  if (!v.ok) return { memory_id: mid, status: statusOfInvalidReason(v.reason), reason: v.reason, ratio: null, decision_model: 'three_state' }
  const memText = `${v.row.gist ?? ''}\n${v.row.detail ?? ''}`.trim()
  if (memText === '') {
    // 裁决 E-3：正文不可读/缺失/损坏 → **not_evaluable**（不计入任何指标的分母，单独记录原因）；
    // 原实现记为 uncertain(insufficient_evidence) 会把"无法评估"混进"不确定"，导致分母被污染。
    return { memory_id: mid, status: REF_STATUS.NOT_EVALUABLE, reason: 'TEXT_UNREADABLE', ratio: null, decision_model: 'three_state' }
  }
  // 层 1：事实关系（方向优先于相似度 —— X-01）
  const dir = directionRelation(claimText, memText)
  if (dir.verdict === 'conflict') {
    // 裁决 E-8 第一句的前提是"**不存在其他支持关系**"。所以先看整段证据里有没有支持片段：
    //   · 有支持片段 + 有方向相反 → mixed（不能因为方向相反就抹掉支持成分）
    //   · 只有方向相反 → irrelevant + direction_conflict
    const frPre = fragmentRelation(claimText, memText, { hi })
    if (frPre.support > 0) {
      return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.MIXED_EVIDENCE, ratio: null, direction: dir.verdict, fragments: frPre, decision_model: 'three_state' }
    }
    return { memory_id: mid, status: REF_STATUS.IRRELEVANT, reason: UNCERTAIN_REASON.DIRECTION_CONFLICT, ratio: null, direction: dir.verdict, decision_model: 'three_state' }
  }
  if ((dir.verdict === 'missing' || dir.verdict === 'unknown') && dir.claim) {
    // 方向信息不足：**不得**判 valid（X-01 第二行）；也不因词面相似而判 valid。
    // 只要主张本身带方向词、而证据读不出方向，且相似度达下界 → 归 direction_missing（专属原因码）。
    const rel0 = relevanceOf(claimText, memText)
    if (rel0.ratio >= lo) {
      return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.DIRECTION_MISSING, ratio: rel0.ratio, direction: 'missing', decision_model: 'three_state' }
    }
  }
  // R2-10/R2-11（A-150③）：引用/转述/假设语境**不得直接当事实证据** → 不足以支持，判 uncertain
  if (negationScopeVerdict(claimText, memText).why === 'quoted_or_hypothetical') {
    return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.INSUFFICIENT_EVIDENCE, ratio: null, decision_model: 'three_state' }
  }

  // 层 1a：片段级事实关系（mixed / contradiction）—— 必须在相似度区间之前
  const fr = fragmentRelation(claimText, memText, { hi })
  if (fr.verdict === 'mixed') {
    return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.MIXED_EVIDENCE, ratio: null, fragments: fr, decision_model: 'three_state' }
  }
  if (fr.verdict === 'adverse_only') {
    // 裁决 2：只有明确反向证据、没有支持事实 → 通常 **irrelevant**（不得仅因"显式否定"判 mixed）
    return { memory_id: mid, status: REF_STATUS.IRRELEVANT, reason: 'ADVERSE_ONLY', ratio: null, fragments: fr, decision_model: 'three_state' }
  }

  // 层 1b：作用域覆盖（有界主张）
  const sc = scopeCovers(claimScope, contextCategory)
  if (sc.bounded && !sc.covered) {
    return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.SCOPE_INSUFFICIENT, ratio: null, scope: sc, decision_model: 'three_state' }
  }
  // 来源可靠性（X-02 原因码之一）：unverified 不直接判 uncertain —— 只在与低相似度叠加时保守
  // 层 2/3：相似度区间决策
  const rel = relevanceOf(claimText, memText)
  const r = rel.ratio
  // E-3 情形②：正文可读但**来源链无法核验** → uncertain/source_uncertain，
  // 与词面相似度无关（相似度高也不得判 valid，相似度低也不得当成"无关"）
  if (sourceReliability === 'unverified') {
    // 1.10.3：source_uncertain 要求**存在词面痕迹**；零痕迹说明与主张毫无交集 → 无关，不是"来源不确定"
    if (r === 0) return { memory_id: mid, status: REF_STATUS.IRRELEVANT, reason: 'IRRELEVANT_EVIDENCE', ratio: r, decision_model: 'three_state' }
    return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.SOURCE_UNCERTAIN, ratio: r, decision_model: 'three_state' }
  }
  if (r < lo) {
    // 有界主张 + 作用域已覆盖 + 词面不匹配 → 不能判"无关"（语义上可能相关，只是词面不同）
    if (sc.bounded && sc.covered) {
      return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.SCOPE_INSUFFICIENT, ratio: r, scope: sc, decision_model: 'three_state' }
    }
    // 低于下界：无关（来源问题在下方统一处理）
    return { memory_id: mid, status: REF_STATUS.IRRELEVANT, reason: 'IRRELEVANT_EVIDENCE', ratio: r, decision_model: 'three_state' }
  }
  if (r <= hi) {
    return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.INSUFFICIENT_EVIDENCE, ratio: r, decision_model: 'three_state' }
  }
  // R1-15（B-54 + 1.9.1 S2 时间项 + 1.9.2）：方向一致、词面覆盖高，但**时间窗互斥**（上周 vs 今天）
  // → 时间项不通过，不得判 valid；规范未指定唯一状态，故取 uncertain + 专属原因码。
  const pc = periodTokenOf(claimText)
  const pm = periodTokenOf(memText)
  if (pc && pm && pc !== pm) {
    return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.TIME_WINDOW_MISMATCH, ratio: r, time: { claim: pc, memory: pm }, decision_model: 'three_state' }
  }
  // D1（O2）：**只有声明了依赖完整性**的规则，missing 才阻断；未声明则行为不变
  if (__requiresCompleteness === true && contentCompleteness == null) {
    return {
      memory_id: mid,
      status: REF_STATUS.NOT_EVALUABLE,
      reason: null,
      ratio: null,
      blocked_by: 'contentCompleteness',
      decision_model: 'three_state',
    }
  }
  // R3-14（A-100 情形③ + B-39）：正文可读、来源可核验，但**内容完整性未知**（无可核对的完整原文）
  // → 即使词面高度一致也不得判 valid；不得判 irrelevant（B-39），取 uncertain + 专属原因码。
  // 注：本仓判据不传 contentCompleteness（只传 claimScope/contextCategory/sourceReliability），
  // 故该分支只在调用方显式传入时生效 —— 判据线对应由判据补传，属**规范 vs 实现缺口**，不在 core 侧绕过。
  if (contentCompleteness === 'unknown' || contentCompleteness === 'partial') {
    return { memory_id: mid, status: REF_STATUS.UNCERTAIN, reason: UNCERTAIN_REASON.CONTENT_INCOMPLETE, ratio: r, completeness: contentCompleteness, decision_model: 'three_state' }
  }
  // ── C-INTEGRATE-01：窗口比较（**仅在 __now 具备时执行**；缺失则整条链路跳过）
  // 契约：只有 comparable===true 且 intersectionStatus==='always_empty' 才改变判定（→ uncertain）
  //       always_non_empty / candidate_dependent / 不可比 → 全部走原路径
  let __windowComparison = __diagnostics ? { executed: false, reason: '__now_missing' } : undefined
  if (__now != null) {
    const tz = context?.timezone ?? null
    const cal = context?.calendarRule ?? undefined
    const nowDate = __now instanceof Date ? __now : new Date(__now)
    // 两侧共用**同一份参数对象**（同一个 now / 时区 / 历法），不允许各自取值
    const wOpts = { now: nowDate, timezone: tz, calendarRule: cal }
    const parseErrors = []
    // 三分法：返回不可构造 → 正常回落；可预期输入异常 → 捕获并回落；非预期内部错误 → 继续抛出
    const safeParse = (text) => {
      try {
        return { ok: true, value: parseWindow(text, wOpts) }
      } catch (e) {
        if (e instanceof RangeError || e instanceof URIError) { parseErrors.push(String(e.message ?? e)); return { ok: false } }
        throw e   // TypeError 等内部错误不得吞噬
      }
    }
    const lw = safeParse(claimText)
    const rw = safeParse(memText)
    // 适配层（C-INTEGRATE-01 实施中发现）：parseWindow 输出 timezone/calendarRule 为**原始字符串**，
    // 而 compareWindows 按 v4.1 契约要求 {status,value} 状态对象。在此适配，**不改动两个模块**。
    const toSide = (parsed) => {
      const tzStatus = parsed.status === 'timezone_missing' ? 'missing'
        : (parsed.status === 'timezone_invalid' ? 'invalid' : 'ok')
      // D2：按**调用方是否真的提供**派生状态，不再因 ?? 'gregorian' 恒为 'ok'
      const calProvided = cal != null && String(cal).trim() !== ''
      const calendarRule = !calProvided
        ? { status: 'missing', value: 'gregorian', source: 'default' }
        : (String(cal) === 'gregorian'
            ? { status: 'ok', value: 'gregorian', source: 'explicit' }
            : { status: 'unsupported', value: null, source: 'explicit' })
      return {
        ...parsed,
        timezone: { status: tzStatus, value: tzStatus === 'ok' ? (parsed.timezone ?? tz) : null },
        calendarRule,
      }
    }
    if (lw.ok && rw.ok) {
      const cmp = compareWindows(toSide(lw.value), toSide(rw.value))
      if (__diagnostics) {
        __windowComparison = {
          executed: true,
          comparable: cmp.windowsComparable,
          notComparableReasons: cmp.notComparableReasons,
          intersectionStatus: cmp.intersectionStatus,
          setRelation: cmp.setRelation,
          dstFold: cmp.dstFold,
          referenceTimeDifferent: cmp.referenceTimeDifferent,
          parsed: {
            left: { status: lw.value.status, family: lw.value.family, candidateCount: lw.value.candidates.length },
            right: { status: rw.value.status, family: rw.value.family, candidateCount: rw.value.candidates.length },
          },
          parseErrors,
        }
      }
      if (cmp.windowsComparable === true && cmp.intersectionStatus === 'always_empty') {
        return {
          memory_id: mid,
          status: REF_STATUS.UNCERTAIN,
          reason: UNCERTAIN_REASON.TIME_WINDOW_MISMATCH,
          ratio: r,
          window: { intersectionStatus: cmp.intersectionStatus, setRelation: cmp.setRelation },
          decision_model: 'three_state',
          ...(__diagnostics ? { __windowComparison } : {}),
        }
      }
    } else if (__diagnostics) {
      __windowComparison = { executed: false, reason: 'parse_failed', parseErrors }
    }
  }

  return {
    memory_id: mid, status: REF_STATUS.VALID, reason: null, ratio: r, decision_model: 'three_state',
    ...(__diagnostics ? { __windowComparison } : {}),
  }
}

/**
 * 把"新尝试的引用"合并进"已有尝试记录"，并**按当前事实重评全部引用**（方案 2 的核心）。
 *
 * - 同 memory_id：保留 first_seen_at（首次尝试时间），更新 last_checked_at；
 * - 状态**变化**时追加 status_history；状态未变**不追加**（幂等）；
 * - 旧格式（v1：只有 {memory_id, at, relevance}）自动升级：补 status/reason/history（起点头记 'legacy'）；
 * - 返回 { refs, count }，count = status === 'valid' 的**不同** memory_id 数。
 */
export function refreshRefs(db, claimText, existing = [], incoming = [], {
  at = null,
  trigger = 'unknown',
  claimScope = null,
  contextCategory = null,
  sourceReliability = null,
  context = null,        // I2：会话级上下文（timezone / calendarRule）
  evidence = null,       // I2：批次级默认证据信息（**仅当 ref 自身无值时**才用，不广播覆盖）
} = {}) {
  const nowAt = at ?? new Date().toISOString()
  const byId = new Map()
  const order = []
  const pushRaw = (raw, fromExisting) => {
    const mid = String(raw?.memory_id ?? raw?.memoryId ?? raw?.id ?? '')
    if (!mid) return
    if (!byId.has(mid)) { byId.set(mid, raw); fromExistingById.set(mid, fromExisting); order.push(mid) }
  }
  const fromExistingById = new Map()
  for (const r of Array.isArray(existing) ? existing : []) pushRaw(r, true)
  for (const r of Array.isArray(incoming) ? incoming : []) pushRaw(r, false)

  const refs = []
  const seenValid = new Set()
  for (const mid of order) {
    const raw = byId.get(mid) ?? {}
    const prevStatus = raw.status ?? null
    const prevReason = raw.reason ?? null
    const firstSeenAt = raw.first_seen_at ?? raw.at ?? nowAt
    const history = (Array.isArray(raw.status_history) ? raw.status_history : []).map((h) => ({
      at: h?.at ?? null,
      from: h?.from ?? null,
      to: h?.to ?? h?.status ?? null,   // 兼容早期只写 status 的条目
      // `status` 与 `to` 是同一个事实的两种叫法，两个都写：
      //   · 便于旧判据/工具按 `status` 读（避免"结构升级导致判据读不到"）
      //   · `to` 用于表达"迁移到哪一状态"，配合 `from` 形成前后状态对
      status: h?.to ?? h?.status ?? null,
      reason: h?.reason ?? null,
      trigger: h?.trigger ?? 'unknown',
      // A-151 / §十二：历史审计字段**不得被下一次归一化抹掉**
      algorithm_version: h?.algorithm_version ?? null,
    }))
    // 只有**真·v1 旧数据**才补 legacy 起点（有 at/relevance 但没有 status）；
    // 全新引用不需要 legacy —— 直接由下面的 changed 分支记第一条状态。
    const isLegacyRow = prevStatus === null && history.length === 0 && (raw.at !== undefined || raw.relevance !== undefined)
    if (isLegacyRow) {
      history.push({ at: raw.at ?? firstSeenAt, from: null, to: 'legacy', status: 'legacy', reason: raw.reason ?? null, trigger: 'migration' })
    }
    // 生产接线（人类裁决：三态条件必须在真实调用路径可达）：
    // 优先用本次调用传入的上下文，其次用该引用历史上存过的上下文；都没有就**如实缺参**（不得伪装成"范围已核实"）。
    const isNewThisRound = fromExistingById.get(mid) !== true
    const ctx = {
      // 本次传入的上下文只用于**本轮新增**的引用；历史引用保持自己存的值（逐条粘性）
      claimScope: (isNewThisRound ? claimScope : null) ?? raw.context?.claim_scope ?? null,
      contextCategory: (isNewThisRound ? contextCategory : null) ?? raw.context?.context_category ?? null,
      sourceReliability: (isNewThisRound ? sourceReliability : null) ?? raw.context?.source_reliability ?? null,
    }
    // I2：**证据级**完整性 —— 只从"当前这条引用自身"解析，绝不跨 ref 借值
    const COMPLETENESS = ['complete', 'partial', 'unknown']
    const cA = raw.completeness
    const cB = raw.contentCompleteness
    const hasA = cA !== undefined && cA !== null
    const hasB = cB !== undefined && cB !== null
    let complStatus = 'missing'
    let complValue = null
    if (hasA && hasB) {
      if (String(cA) === String(cB)) { complStatus = COMPLETENESS.includes(String(cA)) ? 'ok' : 'invalid'; complValue = complStatus === 'ok' ? String(cA) : null }
      else { complStatus = 'conflict'; complValue = null }          // 不择一、不落库真值
    } else if (hasA || hasB) {
      const v = String(hasA ? cA : cB)
      complStatus = COMPLETENESS.includes(v) ? 'ok' : 'invalid'
      complValue = complStatus === 'ok' ? v : null
    } else if (evidence && typeof evidence === 'object' && evidence.contentCompleteness !== undefined && fromExistingById.get(mid) !== true) {
      // 仅**本轮新增**引用可用批次默认值；历史引用保持自身持久值（逐条粘性）
      const v = String(evidence.contentCompleteness)
      complStatus = COMPLETENESS.includes(v) ? 'ok' : 'invalid'
      complValue = complStatus === 'ok' ? v : null
    }

    // I2：冲突/非法 → 本轮**阻断**，不得当作普通缺失继续业务判定
    let now
    if (complStatus === 'conflict' || complStatus === 'invalid') {
      now = {
        status: REF_STATUS.NOT_EVALUABLE,
        reason: undefined,            // 原因码待规范核实，不新造
        ratio: null,
        blockedBy: 'contentCompleteness',
        completenessInput: complStatus,
        decision_model: 'three_state',
      }
    } else {
      now = evaluateRef(db, claimText, mid, {
        ...ctx,
        contentCompleteness: complValue,
        context: context ?? undefined,
        __now: nowAt,          // C-INTEGRATE-01：既有逻辑时刻，**不另取当前时间**
        // D1：证据级依赖声明（仅严格 === true 生效；未声明 → 行为不变）
        __requiresCompleteness: raw.requiresCompleteness === true,
      })
    }
    const changed = now.status !== prevStatus || (now.reason ?? null) !== prevReason
    if (changed) {
      // 人类裁决：历史**不能只记状态名** —— 至少保留变更时间、**前后状态**、原因与**触发来源**
      history.push({
        at: nowAt,
        from: prevStatus,
        to: now.status,
        status: now.status,
        reason: now.reason ?? null,
        trigger: String(trigger),
        algorithm_version: RELEVANCE_ALGORITHM_VERSION,   // A-151：重评必须记录算法版本
      })
    }
    // 人类裁决 2：来源身份（粘性）与当前评估分开；`decision_model` 保留为
    // **evaluation_origin 的兼容别名**（旧判据/旧数据读它），不再承担两种含义。
    const evalOrigin = (raw.evaluation_origin === 'legacy_binary'
      || raw.decision_model === 'legacy_binary'
      || (fromExistingById.get(mid) === true && raw.evaluation_origin === undefined && raw.decision_model === undefined))
      ? 'legacy_binary'
      : 'three_state'
    refs.push({
      memory_id: mid,
      status: now.status,
      reason: now.reason ?? null,
      ratio: now.ratio,
      first_seen_at: firstSeenAt,
      last_checked_at: nowAt,
      // 人类裁决 2：**来源身份粘性**，但"重新评估"是另一件事 —— 两个维度分开记：
      //   · evaluation_origin：这条结果最初由哪套算法产出（legacy_binary 一旦确定不再覆盖）
      //   · current_evaluation：本次评估由哪套算法产出（三态 → three_state）
      evaluation_origin: evalOrigin,
      decision_model: evalOrigin,       // 兼容别名（= evaluation_origin）
      current_evaluation: 'three_state',
      algorithm_version: RELEVANCE_ALGORITHM_VERSION,
      // 上下文持久化：maintain 没有调用方上下文可传，必须能从记录里取回
      context: {
        claim_scope: ctx.claimScope,
        context_category: ctx.contextCategory,
        source_reliability: ctx.sourceReliability,
      },
      // I2b：证据级完整性随引用持久化（逐条粘性）；冲突/非法时写 null 并留诊断标记
      completeness: complStatus === 'ok' ? complValue : null,
      completeness_status: complStatus,
      blocked_by: now.blocked_by ?? now.blockedBy ?? null,
      // 3S-H5f 缺口修复：fact_identity 必须落库，否则 resolveCrossEvidence 的
      // same_fact_not_contradiction 规则**在生产路径永远不可达**（只有单元层能构造）
      fact_identity: raw.fact_identity ?? null,
      status_history: history,
    })
    if (now.status === REF_STATUS.VALID) seenValid.add(mid)
  }
  // 裁决 2026-11-11：跨证据矛盾（同一 claim 的引用集合内）—— 可能把某些 adverse 引用降级为 uncertain
  const cross = resolveCrossEvidence(refs)
  const finalRefs = cross.refs
  const finalCount = finalRefs.filter((r) => (r.decision_state ?? r.status) === REF_STATUS.VALID).length
  return { refs: finalRefs, count: finalCount, cross_evidence_trace: cross.trace }
}


/**
 * 跨证据矛盾判定（裁决 2026-11-11）：
 *   · 范围严格限定为**同一 claim 的引用集合**，不做全局记忆间的任意矛盾搜索；
 *   · 只有**同一适用范围**（context_category 相同，或都未标）下存在无法同时成立的事实，才算候选矛盾；
 *   · 不同时间/情境/程度可同时成立 → **不得**判矛盾；
 *   · 来源不可靠、事实身份不清、范围不足 → **不得**强行判明确矛盾；
 *   · 输出 uncertain + unresolved_contradiction，并**保留可追溯信息**（不只是一个字符串）。
 *
 * 输出：{ changed: boolean, refs, trace }
 */
export function resolveCrossEvidence(refs = []) {
  const list = Array.isArray(refs) ? refs : []
  const scopeKeyOf = (r) => String(r?.context?.context_category ?? '∅')
  const isSupport = (r) => r?.decision_state === 'valid' || r?.status === REF_STATUS.VALID
  const isAdverse = (r) => String(r?.reason ?? '') === 'ADVERSE_ONLY' || String(r?.reason ?? '') === UNCERTAIN_REASON.DIRECTION_CONFLICT
  const sourceOk = (r) => (r?.context?.source_reliability ?? null) !== 'unverified'

  const trace = []
  let changed = false
  const next = list.map((r) => ({ ...r }))

  for (let i = 0; i < next.length; i += 1) {
    const a = next[i]
    if (!isSupport(a) || !sourceOk(a)) continue
    for (let j = 0; j < next.length; j += 1) {
      if (i === j) continue
      const b = next[j]
      if (!isAdverse(b)) continue
      // 适用范围必须相同（不同情境可同时成立 → 不得判矛盾）
      if (scopeKeyOf(a) !== scopeKeyOf(b)) { trace.push({ pair: [a.memory_id, b.memory_id], verdict: 'different_scope_not_contradiction', scope: [scopeKeyOf(a), scopeKeyOf(b)] }); continue }
      // 来源不可靠 / 事实身份不清 → 不强行判矛盾
      if (!sourceOk(b)) { trace.push({ pair: [a.memory_id, b.memory_id], verdict: 'source_unverified_not_contradiction' }); continue }
      if (String(b?.fact_identity?.independence_status ?? '') === 'same_event_restatement') { trace.push({ pair: [a.memory_id, b.memory_id], verdict: 'same_fact_not_contradiction' }); continue }
      // 同一范围内支持与反向无法同时成立 → 候选矛盾
      next[j] = {
        ...b,
        status: REF_STATUS.UNCERTAIN,
        decision_state: 'uncertain',
        evaluation_status: 'evaluable',
        reason: UNCERTAIN_REASON.UNRESOLVED_CONTRADICTION,
        cross_evidence: {
          compared_with: [a.memory_id, b.memory_id],
          scope: scopeKeyOf(a),
          verdict: 'same_scope_unresolvable_conflict',
          support_ref: a.memory_id,
          adverse_ref: b.memory_id,
          basis: 'support 与 adverse 在同一 context_category 内无法同时成立',
        },
        status_history: Array.isArray(b.status_history)
          ? [...b.status_history, { at: b.last_checked_at ?? null, from: b.status ?? null, to: 'uncertain', status: 'uncertain', reason: UNCERTAIN_REASON.UNRESOLVED_CONTRADICTION, trigger: 'cross_evidence', algorithm_version: RELEVANCE_ALGORITHM_VERSION }]
          : b.status_history,
      }
      trace.push({ pair: [a.memory_id, b.memory_id], verdict: 'contradiction_marked', scope: scopeKeyOf(a) })
      changed = true
    }
  }
  return { changed, refs: next, trace }
}

/** 从已存的 refs 记录里取出"当前计入"的记忆 id（供告警/诊断用） */
export function validIdsOf(refs = []) {
  const out = new Set()
  for (const r of Array.isArray(refs) ? refs : []) {
    if (String(r?.status ?? '') === REF_STATUS.VALID) out.add(String(r.memory_id))
  }
  return [...out]
}

