/**
 * 常量与版本：全系统唯一真源。
 *
 * 设计依据：v4.0 §13.6（8 个分层版本）、§6.5（预算）、§6.4（漂移预算）、
 * §5.3（半衰期）、§4.3（评分权重）、§13.5（固定常量）、§7.4（能量参数）。
 *
 * 约束：本文件不引入任何依赖；所有数值必须可被参数覆盖层覆盖（见 params.js）。
 */

/** 8 个分层版本（§13.6，不得合并） */
export const VERSIONS = Object.freeze({
  EVENT_SCHEMA_VERSION: 1,
  SEMANTIC_SCHEMA_VERSION: 1,
  DB_SCHEMA_VERSION: 22,
  PERSONA_SCHEMA_VERSION: 1,
  ASSEMBLY_FORMAT_VERSION: 1,
  POLICY_VERSION: 1,
  ALGORITHM_VERSION: 1,
  CONFIG_VERSION: 1,
  LEDGER_PROTOCOL_VERSION: 1,
})

/** 接口版本（mindcore/1 的继任者） */
export const INTERFACE_VERSION = 'mind/4'

/** 上下文预算（字符；§6.5） */
export const BUDGET = Object.freeze({
  constitution: 600,
  identityAnchor: 120,
  stateCard: 250,
  memoryPack: 400,
  task: 300,
  overview: 200,
  dynamicPreference: 180,
  /** 内容合计 2050 */
  contentTotal: 2050,
  /** 工具 schema 另算 */
  toolSchema: 600,
  /** 最终发送量 2650 */
  sendTotal: 2650,
  /** 人格文档独立预算，不叠加（§6.6） */
  personaDoc: 2800,
  personaDocMin: 1800,
  personaDocMax: 8000,
})

/** 裁剪优先级（§6.5 / 附录 C）：数字越小越不可裁 */
export const CUT_PRIORITY = Object.freeze({
  'CUT-P0': 0,
  'CUT-P1': 1,
  'CUT-P2': 2,
  'CUT-P3': 3,
  'CUT-P4': 4,
  'CUT-P5': 5,
})

/** 半衰期（天；§5.3）。注意：公式内 τ = H / ln2 */
export const HALF_LIFE_DAYS = Object.freeze({
  identity: Infinity,
  prospective: Infinity,
  procedural: 832,
  semantic: 277,
  social: 139,
  affective: 83,
  episodic: 31,
})

/**
 * 「会淡」降档（§1.2 判据 2）：按半衰期倍数分三档，只改**呈现**，不删数据。
 * - 1 个半衰期内：detail（给细节）
 * - 1–3 个半衰期：gist（给摘要）
 * - 超过 3 个：hazy（只给「有这么回事」的模糊提示，仍可召回）
 */
export const FADE = Object.freeze({
  detailHalflives: 1,
  hazyHalflives: 3,
})

/** 关系视角（P2）默认值 */
export const RELATION = Object.freeze({
  kindFlipThreshold: 100,
  volatility: 0.05,
})

/** 评分（§4.3） */
export const SCORING = Object.freeze({
  threshold: 0.3,
  weights: Object.freeze({ rel: 0.6, fresh: 0.2, imp: 0.2 }),
  components: Object.freeze({ alpha: 0.5, beta: 0.35, gamma: 0.15 }),
  freshnessFloor: 0.55,
  freshnessSpan: 0.45,
  /** 名额分档（§4.4） */
  quotaTiers: Object.freeze([
    Object.freeze({ minC: 0.6, quota: 6 }),
    Object.freeze({ minC: 0.5, quota: 4 }),
    Object.freeze({ minC: 0.4, quota: 3 }),
    Object.freeze({ minC: 0, quota: 1 }),
  ]),
  /** 弱线索「差一点」阈值系数（§4.6） */
  weakFactor: 0.75,
})

/** 来源权重（§4.3 的 I 分量） */
export const IMPORTANCE_BY_ORIGIN = Object.freeze({
  userStated: 0.9,
  userConfirmed: 0.8,
  originalEvent: 0.7,
  aggregated: 0.6,
  inferred: 0.4,
  hypothesis: 0.2,
  none: 0.2,
})

/** 生命周期的默认天数门槛（§10.5 / v3 §5.7 沿用） */
export const LIFECYCLE = Object.freeze({
  dormantAfterDays: 180,
  archivedAfterDaysExtra: 90,
})

/** 巩固作业（§5.5 沿用 v3） */
export const CONSOLIDATION = Object.freeze({
  microMax: 30,
  replayMax: 60,
  schemaMax: 20,
})

/** 成长阶段与门槛（§5.5） */
export const GROWTH = Object.freeze({
  stages: Object.freeze(['trust', 'autonomy', 'proactive', 'integration']),
  gateNeeds: Object.freeze({ trust: 1, autonomy: 2, proactive: 2, integration: 1 }),
  /** 时间只是最早可进入时间（天） */
  earliestDays: Object.freeze({ trust: 0, autonomy: 8, proactive: 16, integration: 26 }),
  acceleratedEnabled: false,
})

/** 立场/规矩上限（§5.6） */
export const AGGREGATION = Object.freeze({
  stanceMinGroup: 2,
  stanceMinMentions: 3,
  stanceMinVerified: 2,
  stanceSimilarity: 0.45,
  stanceMax: 12,
  stanceAssembleMax: 8,
  ruleMax: 6,
  scarCoreMax: 8,
})

/** 在场（§7） */
export const PRESENCE = Object.freeze({
  wakeWindowDefault: Object.freeze([12 * 60, 26 * 60]),
  minGapMs: 45 * 60 * 1000,
  hotWindowMs: 10 * 60 * 1000,
  busyWaitMs: 15 * 60 * 1000,
  tailGiveUpMs: 30 * 60 * 1000,
  dailyDefault: 2,
  weeklyDefault: 10,
  consentMaxAsks: 2,
  consentReaskAfterMs: 7 * 24 * 60 * 60 * 1000,
  energy: Object.freeze({
    noisePerHour: 0.12,
    stageStep: 0.06,
    cap: 0.9,
    noResponseDamp: 0.7,
    threshold: 0.8,
    materialCap: 0.3,
    materialHalveAfterMs: 72 * 60 * 60 * 1000,
  }),
  materialWeights: Object.freeze({
    gaps: 0.06,
    stale: 0.04,
    wish: 0.08,
    wall: 0.04,
    echo: 0.12,
    favorite: 0.05,
  }),
})

/** 预约（§7.9） */
export const APPOINTMENT = Object.freeze({
  graceMinDefault: 0,
  graceMinMax: 30,
})

/** 备份 / 恢复（§10） */
export const PORT = Object.freeze({
  latestBackupMinGapMs: 30 * 60 * 1000,
  historyKeepDefault: 2,
  historyEveryDaysDefault: 1,
  eventsSoftCapBytes: 256 * 1024 * 1024,
  eventsSegmentBytes: 16 * 1024 * 1024,
  eventsHardCapCount: 5_000_000,
  warnRatio: 0.8,
  recallTolerancePp: 1,
})

/** 载荷与密钥（§5.10） */
export const PAYLOAD = Object.freeze({
  encryptMode: 'sensitive', // sensitive | all | off
  dekBytes: 32,
  ivBytes: 12,
  tagBytes: 16,
  kekAlg: 'aes-256-gcm',
  digestAlg: 'sha256',
  hmacAlg: 'sha256',
})

/** 隐私（§12） */
export const PRIVACY = Object.freeze({
  sensitivities: Object.freeze(['normal', 'personal', 'sensitive', 'restricted']),
  policyBySensitivity: Object.freeze({
    normal: 'allow',
    personal: 'redact',
    sensitive: 'confirm',
    restricted: 'deny',
  }),
})

/** 事件类型（§5.3） */
export const EVENT_TYPES = Object.freeze([
  'utterance',
  'revise',
  'refusal',
  'scar_candidate',
  'rule_proposed',
  'dream',
  'reunion',
  'evidence_link',
  'user_correction',
  'system_audit',
  'seed',
  'promise',
  'drift',
])

/** 派生实体（§5.3，可重建） */
export const DERIVED = Object.freeze(['stance', 'active_rule', 'growth_stage', 'trait_state', 'scar_view'])

/** 账本动作（§5.10 动作协议 v1） */
export const LEDGER_ACTIONS = Object.freeze(['delete', 'revoke', 'reauthorize', 'restore'])

/** 数据目录内文件名（数据目录整体约定，§10） */
export const FILES = Object.freeze({
  events: 'events.jsonl',
  ledger: 'redaction-ledger.jsonl',
  db: 'mind.db',
  persona: 'persona.md',
  notes: 'notes.json',
  appointments: 'appointments.json',
  works: 'works.json',
  home: 'home.json',
  instance: 'instance.json',
  backupLocator: '.dsh-mind-location.json',
  payloadDir: 'payloads',
  backupDir: 'backups',
  logDir: 'logs',
  traceDir: 'trace',
})

/** 环境变量（优先级高于指针文件） */
export const ENV = Object.freeze({
  home: 'DSH_MIND_HOME',
  tz: 'DSH_MIND_TZ',
  coreId: 'DSH_MIND_CORE_ID',
})
