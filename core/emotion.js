/**
 * §6.4 人格：appraisal 九维 → intensity → 情绪方向表 → 六维状态 → PAD 派生 → 四闸
 *
 * 文档原话：
 *   intensity = relevance · |congruence| · (0.4 + 0.6·certainty) · (0.5 + 0.5·self_involvement) · trait_gain
 *   方向表：12 情绪 × 6 维（valence/arousal/stress/curiosity/confidence/social_warmth）
 *           `+` = 正冲击（幅值 = intensity）、`−` = 负冲击、`0` = 不作用；**这是唯一方向表**
 *   六维状态 + PAD 派生视图（**不单独存储**）
 *   四闸：迟滞 ×1.3 / 破门 0.35（参数见 values.EMOTION）
 */
import { AFFECT_DIMS, INTENSITY_COEF, TRAIT_GAIN, PAD_DERIVE, EMOTION, APPRAISAL_DIMS, APPRAISAL_AGENCY, APPRAISAL_RANGES } from './values.js'
import { getParam } from './params.js'

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0))
const SIGN = (ch) => (ch === '+' ? 1 : ch === '0' || ch === 0 ? 0 : -1)

/**
 * §6.4 唯一的 12×6 方向表（逐字对应文档表格）。
 * 列序：valence / arousal / stress / curiosity / confidence / social_warmth
 */
export const EMOTION_DIRECTIONS = Object.freeze({
  joy: Object.freeze({ valence: '+', arousal: '+', stress: '−', curiosity: '+', confidence: '+', social_warmth: '+' }),
  contentment: Object.freeze({ valence: '+', arousal: '−', stress: '−', curiosity: '0', confidence: '+', social_warmth: '+' }),
  sadness: Object.freeze({ valence: '−', arousal: '−', stress: '+', curiosity: '−', confidence: '−', social_warmth: '−' }),
  anger: Object.freeze({ valence: '−', arousal: '+', stress: '+', curiosity: '0', confidence: '+', social_warmth: '−' }),
  anxiety: Object.freeze({ valence: '−', arousal: '+', stress: '+', curiosity: '−', confidence: '−', social_warmth: '0' }),
  surprise: Object.freeze({ valence: '0', arousal: '+', stress: '0', curiosity: '+', confidence: '−', social_warmth: '0' }),
  disgust: Object.freeze({ valence: '−', arousal: '0', stress: '0', curiosity: '−', confidence: '0', social_warmth: '−' }),
  pride: Object.freeze({ valence: '+', arousal: '+', stress: '−', curiosity: '0', confidence: '+', social_warmth: '0' }),
  shame: Object.freeze({ valence: '−', arousal: '−', stress: '+', curiosity: '−', confidence: '−', social_warmth: '−' }),
  tenderness: Object.freeze({ valence: '+', arousal: '−', stress: '−', curiosity: '0', confidence: '0', social_warmth: '+' }),
  envy: Object.freeze({ valence: '−', arousal: '+', stress: '+', curiosity: '0', confidence: '−', social_warmth: '−' }),
  interest: Object.freeze({ valence: '+', arousal: '+', stress: '−', curiosity: '+', confidence: '+', social_warmth: '+' }),
})

/** §6.4 trait_gain：affect_display ∈ [0,1] → [0.7, 1.3]；缺省（未启用）→ 1.0 */
export function traitGain(x) {
  const raw = x && typeof x === 'object'
    ? (x.affectDisplay ?? x.affect_display ?? x.traitGain ?? x.gain)
    : x
  if (raw === undefined || raw === null) return 1.0
  const v = Number(raw)
  if (!Number.isFinite(v)) return 1.0
  return TRAIT_GAIN.base + TRAIT_GAIN.slope * clamp01(v)
}

/** §6.4 intensity（**用 |congruence|**，不是 congruence） */
export function intensity(o = {}) {
  const relevance = clamp01(o.relevance ?? 0)
  const congruence = Math.abs(Number(o.congruence ?? 0))
  const certainty = clamp01(o.certainty ?? 0)
  const selfInvolvement = clamp01(o.self_involvement ?? o.selfInvolvement ?? 0)
  const emoP = (() => { try { return getParam('emotion') ?? {} } catch { return {} } })()
  const beta = Number(emoP.beta ?? EMOTION.beta ?? 1)
  const gain = traitGain(o.trait_gain ?? o.traitGain ?? o.affectDisplay ?? o.affect_display) * beta
  const c = INTENSITY_COEF
  const raw = relevance
    * congruence
    * (c.certaintyBase + c.certaintySlope * certainty)
    * (c.selfBase + c.selfSlope * selfInvolvement)
    * gain
  return clamp01(raw) // §6.4：intensity 截断到 [0,1]
}

/**
 * §6.4 各维情绪半衰期（文档只写 `h_dim` 未给值 → 本表为**实现自设**，见 doc-ambiguities A13）
 * 单位：毫秒。
 */
export const AFFECT_HALF_LIFE = Object.freeze({
  valence: 12,        // 小时
  arousal: 3,
  stress: 6,
  curiosity: 2,
  confidence: 24,
  social_warmth: 24,
})

/** 情绪效价（取方向表的 valence 列） */
export function emotionValence(emotion) {
  const d = EMOTION_DIRECTIONS[String(emotion)]
  if (!d) return '0'
  return d.valence
}

/** §6.4 六维状态归一（缺省用 baseline） */
function stateOf(s = {}) {
  const base = EMOTION.baseline
  const out = {}
  for (const dim of AFFECT_DIMS) out[dim] = clamp01(s?.[dim] ?? base[dim] ?? 0)
  return out
}

/** §6.4 PAD 派生视图（**不落库**）：D = 0.5 + 0.5·confidence − 0.5·stress */
export function derivePAD(state = {}) {
  const s = stateOf(state)
  const p = PAD_DERIVE
  return {
    P: s.valence,
    A: s.arousal,
    D: clamp01(p.dominanceBase + p.confidenceWeight * s.confidence - p.stressWeight * s.stress),
  }
}

/**
 * §6.4 应用一次情绪冲击：按方向表把 intensity 加到六个维度上，再按半衰期衰减 dt。
 * `halfLife` 缺省：不衰减。
 */
export function applyEmotion(payload = {}) {
  const base = EMOTION.baseline
  const state = stateOf(payload.state ?? {})
  // S_target：调用方显式给的状态对象；缺省用 baseline
  const rawTarget = payload.target
  const target = (rawTarget && typeof rawTarget === 'object') ? stateOf(rawTarget) : stateOf(base)
  const dirs = EMOTION_DIRECTIONS[String(payload.emotion)] || {}
  const I = Number(payload.intensity ?? 0)
  const betaP = (() => { try { return getParam('emotion')?.beta } catch { return undefined } })()
  const beta = Number(betaP ?? EMOTION.beta ?? 1)
  const dt = Number(payload.dt ?? 0)

  const next = { ...state }
  for (const dim of AFFECT_DIMS) {
    const sign = SIGN(dirs[dim])
    const E = beta * sign * I                      // 冲击向量：幅值 = intensity·β
    const h = Number(AFFECT_HALF_LIFE[dim] ?? payload.halfLife ?? 0)  // 逐维声明优先
    const factor = (h > 0 && dt > 0) ? Math.pow(0.5, dt / h) : 1
    // 衰减项：向 S_target 靠拢
    next[dim] = clamp01(target[dim] + (state[dim] + E - target[dim]) * factor)
  }
  return next
}

/**
 * §6.4 12 类情绪的判定规则（§6.4 只写"判定表同 v3"，v3.2.6 未收录 →
 * 本函数为**实现自设**的最小判定器，登记在 doc-ambiguities A13）。
 */
export function classifyEmotion(appraisal = {}) {
  const congruence = Number(appraisal.congruence ?? 0)
  const agency = String(appraisal.agency ?? 'circumstance')
  const certainty = Number(appraisal.certainty ?? 0)
  const novelty = Number(appraisal.novelty ?? 0)
  const selfInvolvement = Number(appraisal.self_involvement ?? appraisal.selfInvolvement ?? 0)

  if (novelty >= 0.7 && certainty < 0.5) return 'surprise'
  if (congruence >= 0) {
    if (agency === 'self' && certainty >= 0.5) return 'pride'
    if (selfInvolvement >= 0.6) return 'tenderness'
    if (novelty >= 0.5) return 'interest'
    return certainty >= 0.5 ? 'contentment' : 'joy'
  }
  if (agency === 'self') return certainty >= 0.5 ? 'shame' : 'anxiety'
  if (agency === 'other') return certainty >= 0.5 ? 'anger' : 'envy'
  return certainty >= 0.5 ? 'sadness' : 'disgust'
}

export function dominantNext(payload = {}) {
  const cur = payload.current ?? {}
  const cand = payload.candidate ?? {}
  const curEmotion = cur.emotion ?? payload.currentEmotion ?? null
  const curI = Number(cur.intensity ?? 0)
  const candEmotion = cand.emotion ?? payload.candidateEmotion ?? null
  const candI = Number(cand.intensity ?? 0)
  const emoParam = (() => { try { return getParam('emotion') ?? {} } catch { return {} } })()
  const h = Number(emoParam.hysteresisFactor ?? EMOTION.hysteresisFactor)
  const breakThrough = Number(emoParam.breakThrough ?? EMOTION.breakThrough)
  const safe = payload.safe !== false && payload.safetyVeto !== true && payload.blocked !== true

  if (!candEmotion) return { emotion: curEmotion, switched: false, intensity: curI, reason: 'no_candidate' }
  if (!curEmotion) return { emotion: candEmotion, switched: true, intensity: candI, reason: 'initial' }
  if (candEmotion === curEmotion) return { emotion: curEmotion, switched: false, intensity: Math.max(curI, candI), reason: 'same' }

  // ④ 安全闸：否决时任何闸门都不得覆盖主导情绪
  if (!safe) return { emotion: curEmotion, switched: false, intensity: curI, reason: 'safety_veto' }

  // ① 迟滞（严格 >）：候选强度必须**超过** 当前×1.3
  if (candI > curI * h) return { emotion: candEmotion, switched: true, intensity: candI, reason: 'hysteresis' }

  // ② 破门：要求**反效价**（同效价或零效价不算）
  const curV = emotionValence(curEmotion)
  const candV = emotionValence(candEmotion)
  const opposite = curV !== '0' && candV !== '0' && curV !== candV
  if (opposite && candI >= breakThrough) {
    return { emotion: candEmotion, switched: true, intensity: candI, reason: 'break_through' }
  }

  return { emotion: curEmotion, switched: false, intensity: curI, reason: 'held' }
}

/** §6.4 appraisal 九维校验：越界或缺失 → 拒收（**不得默认补 0.5**） */
export function validateAppraisal(appraisal = {}) {
  for (const dim of APPRAISAL_DIMS) {
    if (!(dim in appraisal)) {
      const err = new Error(`appraisal 缺维度 ${dim}（不得默认补 0.5）`)
      err.code = 'EXTRACTION_INVALID'
      throw err
    }
    const v = appraisal[dim]
    if (dim === 'agency') {
      if (!APPRAISAL_AGENCY.includes(String(v))) {
        const err = new Error(`agency 非法：${v}`)
        err.code = 'EXTRACTION_INVALID'
        throw err
      }
      continue
    }
    const r = APPRAISAL_RANGES[dim]
    if (typeof v !== 'number' || !Number.isFinite(v) || (r && (v < r[0] || v > r[1]))) {
      const err = new Error(`appraisal.${dim} 越界或非数值：${v}`)
      err.code = 'EXTRACTION_INVALID'
      throw err
    }
  }
  return true
}

/**
 * §9.1 `self.appraise` 管线：校验 → intensity → 应用情绪冲击 → 落库（幂等 + 时间取自载荷）。
 */
export function appraise(db, payload = {}) {
  const at = payload.at ?? new Date(Number(payload.atMs ?? 0)).toISOString()
  const appraisal = payload.appraisal ?? {}
  validateAppraisal(appraisal)

  const key = payload.idempotencyKey ?? payload.idempotency_key ?? null
  const fingerprint = JSON.stringify(appraisal)

  // 幂等：同 key 同内容 → 返回首次结果、不重复施加；同 key 不同内容 → VERSION_CONFLICT
  if (key) {
    const prev = db.prepare("SELECT appraisal, emotion, intensity FROM affect_events WHERE source = ? LIMIT 1").get(`appraise|${key}`)
    if (prev) {
      const same = String(prev.appraisal ?? '') === fingerprint
      if (!same) {
        const err = new Error('同一幂等键但内容不同：不允许静默覆盖（§9.1）')
        err.code = 'VERSION_CONFLICT'
        throw err
      }
      return { ok: true, duplicate: true, applied: false, at, emotion: prev.emotion, intensity: Number(prev.intensity) }
    }
  }

  // §9.1：六维状态持久化在 state_kv（每维一行）
  const readState = () => {
    const out = {}
    for (const dim of AFFECT_DIMS) {
      const row = db.prepare('SELECT v FROM state_kv WHERE k = ?').get(dim)
      if (row) out[dim] = clamp01(Number(row.v))
    }
    return out
  }
  const writeState = (st) => {
    for (const dim of AFFECT_DIMS) {
      db.prepare(`INSERT INTO state_kv (k, v, updated_at) VALUES (?,?,?)
                  ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`)
        .run(dim, String(st[dim]), at)
    }
  }

  const lastAt = db.prepare("SELECT MAX(updated_at) AS t FROM state_kv").get()?.t
  const dtHours = payload.dt !== undefined
    ? Number(payload.dt)
    : (lastAt ? Math.max(0, (new Date(at).getTime() - new Date(lastAt).getTime()) / 3600000) : 0)
  const stored = readState()
  const before = AFFECT_DIMS.every((d) => stored[d] !== undefined) ? stored : stateOf(stored)
  // §6.4：情绪只由 appraisal 判定（不带"调用方指定"的后门——未登记的自设能力会被变异检验吃掉）
  const emotion = classifyEmotion(appraisal)
  const i = intensity({ ...appraisal, affectDisplay: payload.affectDisplay ?? payload.affect_display })
  // §6.4 四闸（限幅 → 迟滞 ×1.3 → 破门 .35 **优先于迟滞** → 安全闸）：
  // 原先 `dominantNext` 零调用者，`appraise` 直接用分类结果覆盖主导情绪 ——
  // "被骂了还在笑"这一类 bug 没有任何闸拦。这里把闸接进真实写入路径：
  //   · 上一主导情绪从 `affect_events` 读（**不往 state_kv 加行**：那张表只放六维）
  //   · 无历史事件 → `initial` → 直接采纳（首次调用行为不变）
  const prevEv = (() => {
    try { return db.prepare('SELECT emotion, intensity FROM affect_events ORDER BY at DESC, rowid DESC LIMIT 1').get() } catch { return null }
  })()
  const decided = dominantNext({
    current: prevEv ? { emotion: prevEv.emotion, intensity: Number(prevEv.intensity) } : {},
    candidate: { emotion, intensity: i },
    safe: payload.safe !== false && payload.safetyVeto !== true && payload.blocked !== true,
  })
  const dominant = decided.emotion ?? emotion
  const after = applyEmotion({ state: before, target: payload.target ?? EMOTION.baseline, emotion: dominant, intensity: i, dt: dtHours })
  writeState(after)

  db.prepare(`INSERT INTO affect_events (id, at, appraisal, emotion, intensity, valence, arousal, source)
              VALUES (lower(hex(randomblob(8))), ?, ?, ?, ?, ?, ?, ?)`)
    .run(at, fingerprint, dominant, i, after.valence, after.arousal, key ? `appraise|${key}` : 'appraise')

  return {
    ok: true, duplicate: false, applied: true, at,
    emotion: dominant,      // 四闸后的**主导情绪**（与文档 {emotion, intensity} 出参一致）
    classified: emotion,    // 本次 appraisal 的分类结果（诊断用：看闸是否拦下）
    gateReason: decided.reason,
    intensity: i,
    state: after, pad: derivePAD(after),
  }
}
