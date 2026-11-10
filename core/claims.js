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
