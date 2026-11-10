/**
 * 常量视图与纯函数（重写版·第三稿）
 *
 * 分工（写死）：
 *   `values.js`    唯一字面量来源
 *   `constants.js` ← 本文件：冻结视图 + 纯函数；**运行期不读它拿"当前生效值"**
 *   `params.js`    ← 运行期权威（get/set/回滚/版本）
 *
 * 上一版被审核指出的两个真错，本文件从结构上堵住：
 *   ① `Infinity` 不能 JSON 往返（会变 null）→ 提供 `toWire` / `fromWire` 哨兵
 *   ② 未登记记忆类型原来 `throw`，而 §5.3.2 要求**回退 semantic 并告警**
 */
import * as V from './values.js'

/** 深冻结：浅冻结挡不住 `C.DRIFT_BUDGET.basic[0] = 9`（第五轮 N2 实测） */
function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') return obj
  for (const v of Object.values(obj)) deepFreeze(v)
  return Object.freeze(obj)
}

export const HALF_LIFE_DAYS = deepFreeze({ ...V.HALF_LIFE_DAYS })
export const LN2 = Math.LN2
export const S_PROTECTION_ALPHA = V.DECAY.alpha
export const R_FLOOR = V.DECAY.rFloor
export const REINFORCE_GAIN = V.DECAY.gain
export const SPACING_SCALE = V.DECAY.spacingScale
export const REVIEW_DISCOUNT = V.DECAY.reviewDiscount
export const S_BUMP = Object.freeze({ first: V.DECAY.sFirst, retrieve: V.DECAY.sRetrieve, highArousal: V.DECAY.sHighArousal })
export const HIGH_AROUSAL = V.DECAY.highArousal

export const LIFECYCLE = Object.freeze({ ...V.LIFECYCLE })
export const RECALL = Object.freeze({ ...V.RECALL })
export const ADMIT = Object.freeze({ ...V.ADMIT })
export const BUDGET = Object.freeze({ ...V.BUDGET })
export const BUDGET_TOTAL = V.BUDGET_TOTAL
export const BUDGET_GRAND_TOTAL = V.BUDGET_GRAND_TOTAL
export const CUT_P = Object.freeze({ ...V.CUT_P })
export const PER = Object.freeze({ ...V.PER })
export const CTX = Object.freeze({ ...V.CTX })
export const BASE_TRAITS = Object.freeze([...V.BASE_TRAITS])
export const EXTENDED_TRAITS = Object.freeze([...V.EXTENDED_TRAITS])
export const RELATION_DIMS = Object.freeze([...V.RELATION_DIMS])
export const TRAIT_GAIN = Object.freeze({ ...V.TRAIT_GAIN })
export const HABIT = Object.freeze({ ...V.HABIT })
export const HABIT_GAIN = V.HABIT.gain
export const DRIFT_BUDGET = deepFreeze(JSON.parse(JSON.stringify(V.DRIFT_BUDGET)))
export const TRAIT_SCALE_MAX = V.TRAIT_SCALE_MAX
export const AUTH_PROFILES = Object.freeze([...V.AUTH_PROFILES])
export const BROWSER_GUARDS = Object.freeze([...V.BROWSER_GUARDS])
export const AUTH_FAILURE_NO_BODY = true
export const SALIENCE_WEIGHTS = Object.freeze({ ...V.SALIENCE_WEIGHTS })
export const OUTBOX = deepFreeze({ ...V.OUTBOX, backoffMs: [...V.OUTBOX.backoffMs] })
export const EVENT_TYPES = Object.freeze([...V.EVENT_TYPES])
export const RELATION = deepFreeze(JSON.parse(JSON.stringify(V.RELATION)))
export const STAGES = deepFreeze(JSON.parse(JSON.stringify(V.STAGES)))
export const PRECISION = Object.freeze({ ...V.PRECISION })
export const DAILY_CARD = Object.freeze({ ...V.DAILY_CARD })
export const ALGORITHM_VERSION = V.ALGORITHM_VERSION
export const STATUS_VALUES = Object.freeze([...V.STATUS_VALUES])
export const EPISTEMIC_VALUES = Object.freeze([...V.EPISTEMIC_VALUES])
export const ORIGIN_VALUES = Object.freeze([...V.ORIGIN_VALUES])
export const MEMORY_TYPES = Object.freeze([...V.MEMORY_TYPES])
export const SENSITIVITY_VALUES = Object.freeze([...V.SENSITIVITY_VALUES])
export const CLOUD_POLICY_VALUES = Object.freeze([...V.CLOUD_POLICY_VALUES])
export const ACCESS_SOURCES = Object.freeze([...V.ACCESS_SOURCES])
export const ACTORS = Object.freeze([...V.ACTORS])
export const USER_ACCESS_SOURCES = Object.freeze([...V.USER_ACCESS_SOURCES])
export const EVAL_TARGET = Object.freeze({ ...V.EVAL_TARGET })
export const EVAL = deepFreeze(JSON.parse(JSON.stringify(V.EVAL)))
export const APPRAISAL_DIMS = Object.freeze([...V.APPRAISAL_DIMS])
export const APPRAISAL_RANGES = deepFreeze(JSON.parse(JSON.stringify(V.APPRAISAL_RANGES)))
export const APPRAISAL_AGENCY = Object.freeze([...V.APPRAISAL_AGENCY])
export const EMOTIONS = Object.freeze([...V.EMOTIONS])
export const INTENSITY_COEF = Object.freeze({ ...V.INTENSITY_COEF })
export const PAD_DERIVE = Object.freeze({ ...V.PAD_DERIVE })
export const AFFECT_DIMS = Object.freeze([...V.AFFECT_DIMS])
export const CONSOLIDATION_EPISTEMIC = Object.freeze([...V.CONSOLIDATION_EPISTEMIC])
export const DELETION_STEPS = Object.freeze([...V.DELETION_STEPS])
export const DELETION_STEP_LABELS = Object.freeze({ ...V.DELETION_STEP_LABELS })
export const DELETION_RELATION_RULE = V.DELETION_RELATION_RULE
export const DRIFT_BUCKETS = Object.freeze({ ...V.DRIFT_BUCKETS })
export const GROWTH_ARC = deepFreeze(JSON.parse(JSON.stringify(V.GROWTH_ARC)))
export const GROWTH_ARC_BAND = V.GROWTH_ARC_BAND
export const LOCAL_TOKEN_FILE = V.LOCAL_TOKEN_FILE
export const OUTBOX_RULE = 'same_transaction'
// 补齐 values 里其余常量的视图（第五轮 N2：缺 7 个映射）
export const DECAY = deepFreeze(JSON.parse(JSON.stringify(V.DECAY)))
export const SCORING_WEIGHTS = deepFreeze({ ...V.SCORING_WEIGHTS })
export const CHANNEL_WEIGHTS = deepFreeze({ ...V.CHANNEL_WEIGHTS })
export const GATE = deepFreeze({ ...V.GATE })
export const EMOTION = deepFreeze(JSON.parse(JSON.stringify(V.EMOTION)))
export const TRAIT_DEFAULTS = deepFreeze({ ...V.TRAIT_DEFAULTS })
export const LEARNING = deepFreeze({ ...V.LEARNING })
export const GROWTH_ARC_EXTRA = deepFreeze(JSON.parse(JSON.stringify(V.GROWTH_ARC_EXTRA)))
export const ARC_DIRECTIONS = deepFreeze([...V.ARC_DIRECTIONS])

// 衰减/强化/生命周期/显著性的**唯一实现**在 `decay.js`（它读运行期参数）。
// 这里只做 re-export，避免出现第二套公式（第三轮审核 N5）。
export {
  resolveHalfLife, halfLifeToTau, isNonDecaying, decayFactor,
  reinforceMemory, lifecycleAnchorMs, lifecycleState, salience, passesGate,
  updatesUserAccess, validateAppraisal,
} from './decay.js'

/** 线序列化：§11 要把参数落 parameter_definitions.default_json，Infinity 必须可往返 */
const WIRE_INF = '__Infinity__'
export function toWire(value) {
  if (value === Infinity) return WIRE_INF
  if (value === -Infinity) return '__-Infinity__'
  if (Array.isArray(value)) return value.map(toWire)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = toWire(v)
    return out
  }
  return value
}
export function fromWire(value) {
  if (value === WIRE_INF) return Infinity
  if (value === '__-Infinity__') return -Infinity
  if (Array.isArray(value)) return value.map(fromWire)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = fromWire(v)
    return out
  }
  return value
}
export { PROSPECTIVE_BONUS } from './values.js'
export { DRIFT_WINDOW, DRIFT_OVERFLOW } from './values.js'

// §6.4 方向表（唯一来源在 emotion.js；此处提供常量视图，判据从 constants 侧核对）
export { EMOTION_DIRECTIONS } from './emotion.js'
