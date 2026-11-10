/**
 * **唯一的字面量来源**（single source of literals）
 *
 * 为什么单独一个文件：上一版 `constants.js` 与 `params.js` 各自声明自己是"唯一真源"，
 * 至少 15 个值重复维护，`setParam` 改了参数、`constants` 却不变（审核实测）。
 *
 * 分工（写死，不许再变）：
 *   · `values.js`   —— 只有字面量，没有任何逻辑、不做校验
 *   · `constants.js`—— 由 values 派生的**冻结视图** + 纯函数（换算/衰减）
 *   · `params.js`   —— 由 values 派生的**运行期权威**（可 get/set/回滚/版本）
 *
 * 规则：需要"当前生效值"的代码，一律 `getParam()`；`constants` 只用于纯函数默认参数与测试基准。
 */

/** §5.3 半衰期 H（天，配置存这个） */
export const HALF_LIFE_DAYS = {
  identity: Infinity,
  semantic: 277,
  social: 139,
  procedural: 832,
  episodic: 31,
  affective: 83,
  prospective: Infinity,
}

/** §5.3 衰减公式参数 */
export const DECAY = {
  alpha: 0.6,
  rFloor: 0.02,
  gain: 0.45,
  spacingScale: 3,
  reviewDiscount: 0.5,
  sFirst: 1,
  sRetrieve: 0.5,
  sHighArousal: 2,
  highArousal: 0.7,
}

/** §5.7 生命周期 */
export const LIFECYCLE = { activeToDormantDays: 180, dormantToArchivedDays: 90, restoreMaxPerCall: 3 }

/** §5.6 / §5.6.2 召回与准入 */
export const RECALL = { normalThreshold: 0.15, fuzzyThreshold: 0.10, fuzzyMaxItems: 1, fuzzyMaxChars: 160, rrfK: 60 }
export const ADMIT = { minRel: 0.30, absFloor: 0.05, finalMin: 0.25, mmrLambda: 0.7, graphHops: 0, topK: 5 }

/** §7.3 预算 */
export const BUDGET = {
  constitution: 600, anchor: 120, stateCard: 250, memory: 400,
  task: 300, overview: 200, prefs: 180, toolSchema: 600,
}
export const BUDGET_TOTAL = 2050
export const BUDGET_GRAND_TOTAL = 2650

/** §5.1 显著性 */
export const SALIENCE_WEIGHTS = { novelty: 0.30, affect: 0.25, goal: 0.20, self: 0.15, social: 0.10 }

/** §5.6.2 打分权重与通道权重 */
export const SCORING_WEIGHTS = { rel: 0.45, retention_factor: 0.20, I: 0.15, moodFit: 0.10, timeFit: 0.10 }
export const CHANNEL_WEIGHTS = { L: 1.0, V: 1.0, G: 0.6, T: 0.8, A: 0.5, P: 1.2 }
export const ALGORITHM_VERSION = 'rrf-rank-k60-wmax-v1'

/** §5.1 显著性门 */
export const GATE = { threshold: 0.45, dailyQuota: 60, alertRatio: 2 }   // §11 只登记 threshold/dailyQuota/软/2×

/** §5.6.3 三档精度与详情卡 */
export const PRECISION = {
  gistMinChars: 20, gistMaxChars: 40, detailMaxChars: 150, detailPerTurn: 1,
  detailMaxDays: 7, detailArousalMin: 0.7, quoteMaxChars: 120,
}
export const DAILY_CARD = { minChars: 80, maxChars: 150, validDays: 7 }

/** §6.3 维度 */
export const BASE_TRAITS = ['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity']
export const EXTENDED_TRAITS = [
  'openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism',
  'sharpness', 'clinginess', 'curiosity', 'orderliness', 'expressiveness',
  'affect_display', 'boundary_sense', 'self_deprecation',
]

/** §11 personality 默认值（0–1 输入；库内存 0–100，见 §6.6） */
export const TRAIT_DEFAULTS = { warmth: 0.80, rationality: 0.85, initiative: 0.65, humor: 0.45, patience: 0.90, verbosity: 0.70 }

/** §6.4 情绪 */
export const EMOTION = {
  beta: 1.0, deltaSMax: 1.0, hysteresisFactor: 1.3, breakThrough: 0.35,
  baseline: { valence: 0.65, arousal: 0.40, stress: 0.15, curiosity: 0.80, confidence: 0.75, social_warmth: 0.85 },
}
/** §6.4 trait_gain = 0.7 + 0.6·affect_display */
export const TRAIT_GAIN = { base: 0.7, slope: 0.6 }

/** §6.5 关系四维 */
export const RELATION_DIMS = ['familiarity', 'closeness', 'trust', 'mood_debt']
export const RELATION = {
  familiarity: { gain: 0.01, decay: false },
  closeness: { gain: 0.02, loss: 0.05, halfLifeDays: 90, decay: true },
  trust: { gain: 0.03, deceive: 0.15, decay: false },
  moodDebt: { halfLifeDays: 14, decay: true },
}
/** §6.5 阶段跃迁（合取阈值 + 证据 + 回退） */
export const STAGES = [
  { from: 'stranger', to: 'acquaintance', need: { familiarity: 0.10 }, evidence: { socialMemories: 1 }, fallback: null },
  { from: 'acquaintance', to: 'familiar', need: { familiarity: 0.30, trust: 0.40 }, evidence: { count: 3, spanDays: 7 }, fallback: { trust: 0.25 } },
  { from: 'familiar', to: 'close', need: { closeness: 0.60, trust: 0.60 }, evidence: { socialEvents: 1 }, fallback: { closeness: 0.45 } },
  { from: 'close', to: 'dependent', need: { closeness: 0.85, trust: 0.80 }, evidence: { milestones: 1 }, fallback: { closeness: 0.70 } },
]

/** §6.5 习惯 */
export const HABIT = { decayPerPeriod: 0.02, periodDays: 7, autoThreshold: 0.60, promoteFires: 5, promoteWindowDays: 30, gain: 0.08 }

/** §6.6 漂移预算 [单次, 30 天]，0–100 制 */
export const DRIFT_BUDGET = {
  basic: [3, 10], big5: [3, 10], behavior: [2, 8], boundary: [1, 4], closeness: [2, 15], habit: [8, 50],
}
export const TRAIT_SCALE_MAX = 100

/** §10.5 鉴权三档（真值；§11 里没有 profile） */
export const AUTH_PROFILES = ['development_local', 'single_user_secure', 'remote_or_multi_user']
export const BROWSER_GUARDS = ['host_check', 'origin_allowlist', 'csrf_token', 'no_wildcard_cors', 'local_token']

/** §9.2 outbox 退避与死信 */
export const OUTBOX = { backoffMs: [1000, 2000, 4000], backoffCapMs: 5 * 60 * 1000, maxAttempts: 5 }
/** §9.2 事件类型（11 种，供 outbox.type 的 CHECK 用；**名字必须与文档逐字相同**） */
export const EVENT_TYPES = [
  'memory.encoded', 'memory.recalled', 'memory.archived',
  'affect.changed', 'relationship.updated',
  'persona.proposed', 'persona.committed',
  'intention.due', 'context.assembled', 'goal.proposed', 'turn.ended',
]

/** §4.4 访问来源与发起者 */
export const ACCESS_SOURCES = ['auto_recall', 'explicit_query', 'user_detail_view', 'admin_view', 'timeline_view', 'eval_replay']
export const ACTORS = ['user', 'agent', 'system', 'admin']
/** §4.4：只有这三个 source 才更新 last_user_accessed_at */
export const USER_ACCESS_SOURCES = ['explicit_query', 'user_detail_view', 'timeline_view']

/** §4.5 两轴取值 */
export const STATUS_VALUES = ['candidate', 'active', 'dormant', 'superseded', 'archived', 'deleted']
export const EPISTEMIC_VALUES = ['observed', 'confirmed', 'inferred', 'hypothesis', 'disputed', 'retracted']
export const ORIGIN_VALUES = ['heard', 'said', 'inferred', 'imported', 'dreamed']
export const MEMORY_TYPES = ['episodic', 'semantic', 'social', 'procedural', 'affective', 'prospective', 'identity']
export const SENSITIVITY_VALUES = ['normal', 'personal', 'sensitive', 'restricted']
export const CLOUD_POLICY_VALUES = ['allow', 'redact', 'confirm', 'deny']

/** §11 evaluation 三组 */
/** §5.6.2⑦ 前瞻加成（文档内联 +0.10；与 P 通道权重 1.2 是两件事） */
export const PROSPECTIVE_BONUS = 0.10

export const EVAL = {
  common: {
    state_mode: 'question_time_replay', replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
    update_access_on_recall: false, exclude_deleted: true, enforce_permissions: true,
  },
  experiment_a: {
    freeze_strength: 1, include_retention_term: false, lifecycle_filter: false, include_archived_evidence: true,
    topK: 5, minRel: 0.30, absFloor: 0.05, hasValidHit: 'required', rankBy: 'rel_norm',
    useFinalMin: false, enforcePermissions: true, excludeDeleted: true, excludeInvalid: true,
  },
  // §11 只写"沿用生产门槛"，没有键名；这里不造键，只记四项显式值
  experiment_b: {
    replay_strength: true, include_retention_term: true, lifecycle_filter: true,
    include_archived_evidence: false,
  },
}

/** §11 learning */
export const LEARNING = { confidenceMin: 0.7, evidenceMin: 3, spanDaysMin: 7 }

/** §12.2 评测口径 */
export const EVAL_TARGET = { topK: 5, datasetSize: 714, recallTarget: 620 / 714 }

/** 生命周期/层编号命名空间（禁止裸写 L0/L1） */
export const PER = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5, P6: 6, P7: 7 }
export const CTX = { C0: 0, C1: 1, C2: 2, C3: 3, C4: 4, C5: 5, C6: 6 }
export const CUT_P = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5 }

/** §6.4 九维 appraisal（名字必须与文档逐字相同） */
export const APPRAISAL_DIMS = [
  'relevance', 'congruence', 'agency', 'certainty', 'coping', 'norm', 'self_involvement', 'expectedness', 'novelty',
]
/** §6.4 各维取值域：大多数 [0,1]，congruence/norm 是 [−1,1]，agency 是枚举 */
export const APPRAISAL_RANGES = {
  relevance: [0, 1], congruence: [-1, 1], certainty: [0, 1], coping: [0, 1],
  norm: [-1, 1], self_involvement: [0, 1], expectedness: [0, 1], novelty: [0, 1],
}
/** agency 是枚举，不是数值 */
export const APPRAISAL_AGENCY = ['self', 'other', 'circumstance']
/** §6.4 十二类情绪 */
export const EMOTIONS = [
  'joy', 'sadness', 'anger', 'anxiety', 'surprise', 'disgust',
  'pride', 'shame', 'tenderness', 'envy', 'interest', 'contentment',
]
/** §6.4 intensity = rel·|cong|·(0.4+0.6·certainty)·(0.5+0.5·self_inv)·gain */
export const INTENSITY_COEF = { certaintyBase: 0.4, certaintySlope: 0.6, selfBase: 0.5, selfSlope: 0.5 }
/** §6.4 PAD 为派生视图：D = 0.5 + 0.5·confidence − 0.5·stress（不单独存储） */
export const PAD_DERIVE = { dominanceBase: 0.5, confidenceWeight: 0.5, stressWeight: 0.5 }
/** §6.4 六维为权威源（PAD 由它们派生） */
export const AFFECT_DIMS = ['valence', 'arousal', 'stress', 'curiosity', 'confidence', 'social_warmth']

/** §5.4 巩固只允许产出这三态（不得直接 confirmed） */
export const CONSOLIDATION_EPISTEMIC = ['observed', 'inferred', 'hypothesis']

/** §10.4 删除作业七步（顺序即执行序）：原文→摘要→全文索引→向量索引→缓存→备份→关系边 */
export const DELETION_STEPS = ['raw', 'summary', 'fts', 'vector', 'cache', 'backup', 'relations']
/** 步骤 → 文档中文名（用于与设计原文对齐核对） */
export const DELETION_STEP_LABELS = {
  raw: '原文', summary: '摘要', fts: '全文索引', vector: '向量索引',
  cache: '缓存', backup: '备份', relations: '关系边',
}
/** §10.4 关系边处理：删边不删记录 */
export const DELETION_RELATION_RULE = 'delete_edges_only'

/** §6.6 漂移桶：维度名 → 预算桶（boundary_sense 单独一桶，属"覆盖"关系） */
/** §6.6 漂移窗口的**读法**（文档未定开闭与溢出策略 → 登记 A14/A15；住 core 才能被变异检验打到） */
export const DRIFT_WINDOW = Object.freeze({ days: 30, interval: 'closed' })
/** 余量不足时的策略：截断到剩余额度（A15） */
export const DRIFT_OVERFLOW = 'truncate_to_remaining'

export const DRIFT_BUCKETS = {
  warmth: 'basic', rationality: 'basic', initiative: 'basic', humor: 'basic', patience: 'basic', verbosity: 'basic',
  openness: 'big5', conscientiousness: 'big5', extraversion: 'big5', agreeableness: 'big5', neuroticism: 'big5',
  sharpness: 'behavior', clinginess: 'behavior', curiosity: 'behavior', orderliness: 'behavior',
  expressiveness: 'behavior', affect_display: 'behavior', self_deprecation: 'behavior',
  boundary_sense: 'boundary',
  closeness: 'closeness',
  habit: 'habit',
}
/** §6.6 成长弧线：**19 维每维**都要有方向 + ±5 演化带（文档写"每维设方向与 ±5 演化带"） */
export const GROWTH_ARC_BAND = 5
const ARC_DIR = {
  // 6 基础维
  warmth: 'increasing', rationality: 'increasing', initiative: 'increasing',
  humor: 'stable', patience: 'increasing', verbosity: 'stable',
  // 大五
  openness: 'increasing', conscientiousness: 'increasing', extraversion: 'stable',
  agreeableness: 'increasing', neuroticism: 'decreasing',
  // 行为层
  sharpness: 'stable', clinginess: 'decreasing', curiosity: 'increasing',
  orderliness: 'increasing', expressiveness: 'stable', affect_display: 'stable', self_deprecation: 'stable',
  // 边界专用
  boundary_sense: 'increasing',
}
export const GROWTH_ARC = Object.fromEntries(
  Object.entries(ARC_DIR).map(([dim, direction]) => [dim, { direction, band: GROWTH_ARC_BAND }]))
/** §6.6 允许的弧线方向（自由字符串会让"每维设方向"退化成口号） */
export const ARC_DIRECTIONS = ['increasing', 'decreasing', 'stable']
/** §6.5 关系系统的 closeness 也有演化带（不属 19 维，列此仅为口径统一） */
export const GROWTH_ARC_EXTRA = { closeness: { direction: 'increasing', band: GROWTH_ARC_BAND } }

/** §10.5 本地令牌文件（最弱保护） */
export const LOCAL_TOKEN_FILE = 'approval-token.txt'
