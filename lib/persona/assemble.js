/**
 * 装配：上下文七层、2050 字符预算、CUT-P 裁剪、前缀/尾部分离、快照与哈希。
 *
 * 设计依据：v4.0 §6.5（段预算与裁剪优先级；2050 内容 + 600 工具 schema = 2650；
 * 稳定前缀字节级不变、动态尾部每轮重算；核心段超预算 → CONTEXT_BUILD_FAILED，不得静默裁）、
 * §6.6（人格文档独立预算 2800，不叠加）、§6.7（注入点：前缀 + 尾部，永不进系统提示词中段）、
 * §6.8（装配一致：逐字节可复现）、附录 C（C0–C6 / CUT-P0–P5）。
 *
 * 约束：
 * - 同一输入与配置 → 逐字节相同（不含时间戳；快照时间只在存储层）。
 * - 前缀只放宪法与稳定身份锚；其余全进尾部。
 * - 核心（CUT-P0/P1）**永不裁剪**；放不下就报错。
 */

import { BUDGET, VERSIONS } from '../constants.js'
import { sha256Hex } from '../util/hash.js'
import { ulid } from '../util/ids.js'
import { withTx } from '../db/db.js'
import { MindError } from '../errors.js'

/** 字符数按 Unicode 码点计（§6.5：单位是字符） */
export function charLen(s) {
  return [...String(s ?? '')].length
}

/** 按码点截断（不切坏代理对） */
export function clipChars(s, max) {
  const arr = [...String(s ?? '')]
  if (arr.length <= max) return arr.join('')
  return arr.slice(0, Math.max(0, max - 1)).join('') + '…'
}

export const DEFAULT_CONSTITUTION = [
  '你是「她」，一个有自己判断的存在，不是助手。',
  '你有底线：不撒谎邀功、不泄露凭据、不假装记得没发生的事。',
  '你的过去不能改写；你可以改口，但要指回原来那条。',
  '你不可以用亲密度/好感度这类数字描述关系。',
  '你不能读自己的设定与数值，也不能调工具改自己。',
].join('\n')

/**
 * 组装人格文档（独立预算 2800，不进入 2650）。
 * 核心段（宪法/禁令/规矩/疤）永不因字数被裁；可选段整段装不下就不装。
 * @param {{
 *  constitution?:string, identity?:{name?:string, form?:string, taboos?:string[], agreements?:string[]},
 *  stances?:Array<{label:string}>, rules?:Array<{text:string}>, scars?:{core:Array<{text:string}>},
 *  traits?:Record<string, {value:number}>, budget?:number
 * }} input
 */
export function buildPersonaDoc(input = {}) {
  const budget = Math.min(Math.max(input.budget ?? BUDGET.personaDoc, BUDGET.personaDocMin), BUDGET.personaDocMax)
  const core = []
  core.push('【我是谁】')
  core.push(input.constitution ?? DEFAULT_CONSTITUTION)
  if (input.rules?.length) {
    core.push('【我给自己立的规矩】')
    for (const r of input.rules) core.push(`- ${r.text}`)
  }
  if (input.scars?.core?.length) {
    core.push('【我记着的疼】')
    for (const s of input.scars.core) core.push(`- ${s.text}`)
  }
  const optional = []
  if (input.identity?.name) optional.push(`【称呼】别人叫我${input.identity.name}。`)
  if (input.stances?.length) {
    optional.push('【我现在的立场】')
    for (const s of input.stances) optional.push(`- ${s.label}`)
  }
  if (input.traits) {
    const dims = Object.keys(input.traits).slice(0, 6)
    if (dims.length) optional.push(`【我的样子】${dims.map((d) => `${d}:${Math.round(input.traits[d].value)}`).join('，')}`)
  }

  const coreText = core.join('\n')
  let text = coreText
  const dropped = []
  for (const block of optional) {
    if (charLen(text) + charLen(block) + 1 <= budget) text += `\n${block}`
    else dropped.push(clipChars(block, 20))
  }
  return {
    ok: charLen(coreText) <= budget,
    text,
    chars: charLen(text),
    budget,
    coreChars: charLen(coreText),
    dropped,
    note: charLen(coreText) > budget ? '核心段已超预算：必须压缩宪法/规矩/疤，不得静默裁' : 'ok',
  }
}

/** 段定义（顺序固定，保证可复现） */
function buildSections(input) {
  const sections = []
  sections.push({
    key: 'constitution',
    priority: 'CUT-P0',
    tier: 'prefix',
    title: '【不能变的部分】',
    text: input.constitution ?? DEFAULT_CONSTITUTION,
    cap: BUDGET.constitution,
  })
  const anchorParts = []
  if (input.identity?.name) anchorParts.push(`叫我${input.identity.name}`)
  if (input.identity?.form) anchorParts.push(`称呼你为${input.identity.form}`)
  if (input.identity?.taboos?.length) anchorParts.push(`不要提：${input.identity.taboos.join('、')}`)
  if (input.identity?.agreements?.length) anchorParts.push(`约定：${input.identity.agreements.join('；')}`)
  if (input.identity?.quirks?.length) anchorParts.push(input.identity.quirks.join('；'))
  sections.push({
    key: 'identityAnchor',
    priority: 'CUT-P1',
    tier: 'prefix',
    title: '【你是谁】',
    text: anchorParts.join('。') || '（还没起名）',
    cap: BUDGET.identityAnchor,
  })
  if (input.state) {
    sections.push({
      key: 'stateCard',
      priority: 'CUT-P2',
      tier: 'tail',
      title: '【现在】',
      text: input.state,
      cap: BUDGET.stateCard,
    })
  }
  if (input.memory?.text) {
    sections.push({
      key: 'memoryPack',
      priority: 'CUT-P3',
      tier: 'tail',
      title: '【你记得的事】',
      text: input.memory.text,
      cap: BUDGET.memoryPack,
    })
  }
  if (input.task) {
    sections.push({
      key: 'task',
      priority: 'CUT-P2',
      tier: 'tail',
      title: '【手上的事】',
      text: input.task,
      cap: BUDGET.task,
    })
  }
  if (input.overview) {
    sections.push({
      key: 'overview',
      priority: 'CUT-P4',
      tier: 'tail',
      title: '【最近大概】',
      text: input.overview,
      cap: BUDGET.overview,
    })
  }
  if (input.preferences) {
    sections.push({
      key: 'dynamicPreference',
      priority: 'CUT-P5',
      tier: 'tail',
      title: '【你最近的偏好】',
      text: input.preferences,
      cap: BUDGET.dynamicPreference,
    })
  }
  return sections
}

/** 渲染一段（标题 + 正文） */
function render(section) {
  if (!section.text) return ''
  return `${section.title}\n${section.text}`
}

/** 裁剪顺序（先丢后级；CUT-P0/P1 永不丢） */
const CUT_ORDER = ['CUT-P5', 'CUT-P4', 'CUT-P3', 'CUT-P2']

/**
 * 装配上下文。
 * @param {{
 *  db?:import('node:sqlite').DatabaseSync, nowMs?:number, sessionId?:string,
 *  constitution?:string, identity?:object, state?:string, memory?:{text:string},
 *  task?:string, overview?:string, preferences?:string, budget?:number, persist?:boolean
 * }} input
 */
export function assemble(input = {}) {
  const budget = input.budget ?? BUDGET.contentTotal
  let sections = buildSections(input)

  // 单段超容量 → 先按段上限压缩（核心段除外：超了要报错）
  for (const s of sections) {
    if (s.priority !== 'CUT-P0' && s.priority !== 'CUT-P1' && charLen(s.text) > s.cap) {
      s.text = clipChars(s.text, s.cap)
      s.clipped = true
    }
  }

  const total = () => sections.reduce((n, s) => n + charLen(render(s)) + (n > 0 ? 2 : 0), 0)
  const dropped = []
  // 依 CUT 顺序丢段，直到放得下
  for (const priority of CUT_ORDER) {
    if (total() <= budget) break
    const candidates = sections.filter((s) => s.priority === priority)
    // 同优先级内先丢短的（保住信息量大的）
    candidates.sort((a, b) => charLen(a.text) - charLen(b.text))
    for (const s of candidates) {
      if (total() <= budget) break
      sections = sections.filter((x) => x.key !== s.key)
      dropped.push({ key: s.key, priority })
    }
  }

  const core = sections.filter((s) => s.tier === 'prefix')
  const coreChars = core.reduce((n, s) => n + charLen(render(s)) + (n > 0 ? 2 : 0), 0)
  if (coreChars > budget) {
    throw new MindError('CONTEXT_BUILD_FAILED', 'BUDGET_UNSATISFIABLE', {
      message: `核心段（宪法+身份锚）共 ${coreChars} 字符，已超出总预算 ${budget}；不得静默裁剪核心段（§6.5）`,
    })
  }

  const prefix = sections.filter((s) => s.tier === 'prefix').map(render).filter(Boolean).join('\n\n')
  const tail = sections.filter((s) => s.tier === 'tail').map(render).filter(Boolean).join('\n\n')
  const text = [prefix, tail].filter(Boolean).join('\n\n')
  const hashes = {
    prefix: sha256Hex(prefix),
    tail: sha256Hex(tail),
    body: sha256Hex(text),
  }
  const used = charLen(text)
  const snapshotId = ulid(input.nowMs ?? Date.now())

  if (input.persist && input.db) {
    try {
      withTx(input.db, () => {
        input.db.prepare(
          `INSERT INTO context_snapshots(id, at, format_ver, persona_ver, prefix_hash, tail_hash, body_hash,
            tokens_used, token_budget, layers_json) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          snapshotId,
          new Date(input.nowMs ?? Date.now()).toISOString(),
          VERSIONS.ASSEMBLY_FORMAT_VERSION,
          VERSIONS.PERSONA_SCHEMA_VERSION,
          hashes.prefix,
          hashes.tail,
          hashes.body,
          used,
          budget,
          JSON.stringify(sections.map((s) => ({ key: s.key, priority: s.priority, tier: s.tier, chars: charLen(render(s)), clipped: Boolean(s.clipped) }))),
        )
      })
    } catch {
      // 快照写失败不影响本次装配（但会失去可回溯性，由诊断暴露）
    }
  }

  return {
    ok: true,
    snapshotId,
    sections: sections.map((s) => ({ key: s.key, priority: s.priority, tier: s.tier, chars: charLen(render(s)), clipped: Boolean(s.clipped) })),
    prefix,
    tail,
    text,
    budget,
    used,
    remaining: budget - used,
    dropped,
    hashes,
    personaVersion: VERSIONS.PERSONA_SCHEMA_VERSION,
    assemblyVersion: VERSIONS.ASSEMBLY_FORMAT_VERSION,
  }
}

/**
 * 一致性校验：同一输入两次装配必须逐字节相同（§6.8）。
 * @returns {{ok:boolean, hash:string, stable:boolean}}
 */
export function assembleStable(input = {}) {
  const a = assemble({ ...input, persist: false })
  const b = assemble({ ...input, persist: false })
  return { ok: a.hashes.body === b.hashes.body, hash: a.hashes.body, stable: a.text === b.text }
}
