/**
 * 参数覆盖层（§13.5 参数治理四条）。
 *
 * 文档要求：
 *   1. **范围校验**：越界夹到边界**并告警**（判据：传 999 → 生效为上限且留日志）
 *   2. **可追溯**：记录 `algorithmVersion + configVersion`（任一结果可答"哪一版参数"）
 *   3. **可覆盖**：配置文件 / 环境变量可改（界面无此项）
 *   4. **可对比**：重放可报 top-k 差异率（由调用方基于 versions 实现）
 *
 * 实现约束：
 * - 本模块**不引入依赖**；只读 `constants.js` 的默认值；
 * - 覆盖来源优先级：默认值 < `<数据根>/params.json` < 环境变量 `DSH_MIND_PARAMS`（JSON）；
 * - 只允许覆盖**白名单**里的键；未知键**告警并忽略**（不得静默生效）；
 * - 结果按 `root` 缓存；`reload()` 强制重读。
 */

import fs from 'node:fs'
import path from 'node:path'
import { SCORING, PRESENCE, RELATION, VERSIONS } from './constants.js'
import { sha256Hex } from './util/hash.js'

/** 允许覆盖的键：点路径 → 取值边界 */
const SPEC = Object.freeze({
  'scoring.threshold': { min: 0, max: 1, label: '相关性门槛', desc: 'C 低于它的候选直接落选。这是唯一的准入门槛；调高更严格，调低更宽松。' },
  'scoring.weights.rel': { min: 0, max: 1, label: '排序权重·相关性', desc: '排序公式里 C 的占比。三项权重之和必须为 1，否则整套退回初值 0.6/0.2/0.2。' },
  'scoring.weights.fresh': { min: 0, max: 1, label: '排序权重·新鲜度', desc: '排序公式里 A 的占比。只影响排序，不影响准入。' },
  'scoring.weights.imp': { min: 0, max: 1, label: '排序权重·重要性', desc: '排序公式里 I 的占比。只影响排序，不影响准入。' },
  'scoring.components.alpha': { min: 0, max: 1, label: '分量 α（词法）', desc: '相关性内部：词法匹配分 lex 的权重。BM25 会先按 p95 或小库 min–max 归一化。' },
  'scoring.components.beta': { min: 0, max: 1, label: '分量 β（向量）', desc: '相关性内部：向量余弦 sem 的权重。没有向量提供者时 β=0，并把 α、γ 按比例放大到和=1。' },
  'scoring.components.gamma': { min: 0, max: 1, label: '分量 γ（上下文）', desc: '相关性内部：上下文线索 ctx 的权重（话题连续、任务命中、查询侧时间表达）。' },
  'archive.allowEdit': { min: 0, max: 1, label: '编辑档案', desc: '0/1 开关。打开后允许在面板里改人物档案（加事实、记印象、加共同经历）；关闭时这些写入一律拒绝（edit_disabled）。' },
  'scoring.weakFactor': { min: 0, max: 1, label: '「差一点」系数', desc: '空召回时，C ≥ 门槛×该值 的候选只作提示线索（标 weak），不进事实证据集合。' },
  'presence.energy.threshold': { min: 0, max: 2, label: '劲儿阈值', desc: '能量 ≥ 它才允许主动开口。底下四个参数共同决定能量。' },
  'presence.energy.noisePerHour': { min: 0, max: 1, label: '底噪速度（每小时）', desc: '距上次行动每过 1 小时积累多少底噪。阶段越高实际速度越快（受下一项加成）。' },
  'presence.energy.stageStep': { min: 0, max: 1, label: '阶段加成', desc: '每升一个成长阶段，底噪速度增加的比例（0.06 = 每阶 +6%）。' },
  'presence.energy.cap': { min: 0, max: 2, label: '底噪封顶', desc: '只封顶底噪，不压低材料贡献；两者相加后能量上限为 cap + materialCap。' },
  'presence.energy.materialCap': { min: 0, max: 1, label: '材料总上限', desc: '桌上各类材料加权求和后的封顶值。' },
  'presence.energy.noResponseDamp': { min: 0, max: 1, label: '没人接的折扣', desc: '上次开口没人回应时，底噪乘这个折扣；只打底噪，不打材料。' },
  'presence.wakeWindowStartMin': { min: 0, max: 48 * 60, label: '醒着时段·起', desc: '当天第几分钟开始可以主动开口（720 = 12:00，0 = 00:00）。' },
  'presence.wakeWindowEndMin': { min: 0, max: 48 * 60, label: '醒着时段·止', desc: '可以超过 1440 表示跨午夜（1560 = 次日 02:00）。必须大于起点，否则退回默认 720–1560。' },
  'presence.minGapMs': { min: 0, max: 24 * 3600 * 1000, label: '最小间隔（毫秒）', desc: '两次主动开口之间至少隔多久。默认 2700000 = 45 分钟。' },
  'relation.kindFlipThreshold': {
    min: 10,
    max: 1000,
    label: '关系类型变更阈值',
    desc: '关系类型（如朋友→伴侣）变更需要累计多少次同向证据。默认 100；调低更容易变，调高更稳。',
  },
  'presence.hotWindowMs': { min: 0, max: 24 * 3600 * 1000, label: '热窗（毫秒）', desc: '你刚说过话的这段时间内她不会主动开新一轮。默认 600000 = 10 分钟。' },
  'presence.dailyDefault': { min: 0, max: 100, label: '每日额度', desc: '每天最多主动搭话次数。额度用完当天不再开口。' },
  'presence.weeklyDefault': { min: 0, max: 700, label: '每周额度', desc: '每周最多主动搭话次数，与每日额度同时生效，取更严格的那个。' },
})

/**
 * 生成参数描述清单（客户端参数页用：值 + 边界 + 人话说明）。
 * @param {ReturnType<typeof getParams>} params
 * @returns {Array<{key:string,label:string,desc:string,min:number,max:number,value:any}>}
 */
export function describeParams(params) {
  return Object.entries(SPEC).map(([key, spec]) => {
    const value = getPath(params, key)
    return { key, label: spec.label, desc: spec.desc, min: spec.min, max: spec.max, value: value ?? null }
  })
}

const clone = (v) => JSON.parse(JSON.stringify(v))
const getPath = (obj, p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
const setPath = (obj, p, v) => {
  const keys = p.split('.')
  let cur = obj
  for (const k of keys.slice(0, -1)) {
    if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {}
    cur = cur[k]
  }
  cur[keys[keys.length - 1]] = v
}

/** 逐键套用覆盖，越界夹取并告警 */
function applyOverrides(base, overrides, warnings, sourceLabel) {
  if (!overrides || typeof overrides !== 'object') return
  for (const [key, raw] of Object.entries(overrides)) {
    const spec = SPEC[key]
    if (!spec) {
      warnings.push(`未知参数被忽略：${key}（来源 ${sourceLabel}）`)
      continue
    }
    const num = Number(raw)
    if (!Number.isFinite(num)) {
      warnings.push(`参数不是数字被忽略：${key}=${JSON.stringify(raw)}（来源 ${sourceLabel}）`)
      continue
    }
    let value = num
    if (num < spec.min) {
      value = spec.min
      warnings.push(`参数越界夹取下限：${key} ${num} → ${spec.min}（来源 ${sourceLabel}）`)
    } else if (num > spec.max) {
      value = spec.max
      warnings.push(`参数越界夹取上限：${key} ${num} → ${spec.max}（来源 ${sourceLabel}）`)
    }
    setPath(base, key, value)
  }
}

/** 权重之和必须为 1，否则退回文档初值（§4.3） */
function ensureWeights(base, warnings) {
  const w = base.scoring.weights
  const sum = w.rel + w.fresh + w.imp
  if (Math.abs(sum - 1) > 1e-9) {
    warnings.push(`权重之和为 ${sum.toFixed(4)}，不为 1 → 退回初值 0.6/0.2/0.2`)
    base.scoring.weights = { ...SCORING.weights }
  }
  const c = base.scoring.components
  const csum = c.alpha + c.beta + c.gamma
  if (csum <= 0) {
    warnings.push('分量权重之和 ≤0 → 退回初值 0.5/0.35/0.15')
    base.scoring.components = { ...SCORING.components }
  }
}

const cache = new Map()

/**
 * 取（并缓存）有效参数。
 * @param {{root?:string, reload?:boolean}} [opts]
 * @returns {{scoring:object, presence:object, versions:{algorithmVersion:string, configVersion:string}, warnings:string[], sources:string[]}}
 */
export function getParams(opts = {}) {
  const root = opts.root ?? process.env.DSH_MIND_HOME ?? path.join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh-mind')
  const key = path.resolve(root)
  if (!opts.reload && cache.has(key)) return cache.get(key)

  const warnings = []
  const sources = ['defaults']
  const base = { scoring: clone(SCORING), presence: clone(PRESENCE), relation: clone(RELATION), archive: { allowEdit: 0 } }

  // ② 配置文件
  const filePath = path.join(root, 'params.json')
  let fileOverrides = null
  try {
    if (fs.existsSync(filePath)) {
      fileOverrides = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      sources.push(`file:${path.basename(filePath)}`)
    }
  } catch (error) {
    warnings.push(`params.json 解析失败被忽略：${error.message}`)
  }
  applyOverrides(base, fileOverrides, warnings, 'file')

  // ③ 环境变量
  let envOverrides = null
  try {
    if (process.env.DSH_MIND_PARAMS) {
      envOverrides = JSON.parse(process.env.DSH_MIND_PARAMS)
      sources.push('env:DSH_MIND_PARAMS')
    }
  } catch (error) {
    warnings.push(`DSH_MIND_PARAMS 解析失败被忽略：${error.message}`)
  }
  applyOverrides(base, envOverrides, warnings, 'env')

  ensureWeights(base, warnings)

  // 醒着时段：由起止分钟合成数组（跨午夜允许 end > 24*60）
  const ws = Number.isFinite(base.presence.wakeWindowStartMin) ? base.presence.wakeWindowStartMin : PRESENCE.wakeWindowDefault[0]
  const we = Number.isFinite(base.presence.wakeWindowEndMin) ? base.presence.wakeWindowEndMin : PRESENCE.wakeWindowDefault[1]
  if (we <= ws) {
    warnings.push(`醒着时段非法（end ${we} ≤ start ${ws}）→ 退回默认 [${PRESENCE.wakeWindowDefault.join(', ')}]`)
    base.presence.wakeWindow = [...PRESENCE.wakeWindowDefault]
  } else {
    base.presence.wakeWindow = [ws, we]
  }
  base.presence.wakeWindowStartMin = base.presence.wakeWindow[0]
  base.presence.wakeWindowEndMin = base.presence.wakeWindow[1]

  const fingerprint = sha256Hex(
    JSON.stringify({ scoring: base.scoring, presence: base.presence, relation: base.relation, algorithm: VERSIONS.ALGORITHM_VERSION }),
  ).slice(0, 8)
  const configFingerprint = sha256Hex(JSON.stringify({ file: fileOverrides, env: envOverrides })).slice(0, 8)

  const result = {
    scoring: base.scoring,
    presence: base.presence,
    relation: base.relation,
    archive: base.archive,
    versions: {
      algorithmVersion: `v${VERSIONS.ALGORITHM_VERSION}-${fingerprint}`,
      configVersion: `v${VERSIONS.CONFIG_VERSION}-${configFingerprint}`,
    },
    warnings,
    sources,
    root: key,
  }
  cache.set(key, result)
  return result
}

/** 清缓存（测试与热重载用） */
export function resetParams() {
  cache.clear()
}

export const PARAM_SPEC = SPEC
