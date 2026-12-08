/**
 * v70 人格核心层：名字 / 自称 / 称呼 / 底线。
 *
 * 这些字段只来自人物卡，不由风格演化写入；风格演化只动 style_profiles。
 * 本文件提供快照/比较，用于审计“自动流程没有改核心层”。
 */
export const CORE_IDENTITY_KEYS = Object.freeze(['名字', '自称', '称呼', '底线'])
export const CORE_FIELDS = Object.freeze(['name', 'selfRef', 'addressOwner', 'bottomLines'])

export function coreOf(card = {}) {
  const identity = card?.identity ?? {}
  return {
    name: String(card?.name ?? identity['名字'] ?? '').trim(),
    selfRef: String(identity['自称'] ?? '').trim(),
    addressOwner: String(identity['称呼'] ?? identity['对主人的称呼'] ?? '').trim(),
    bottomLines: String(identity['底线'] ?? '').trim(),
  }
}

export function coreHash(core = {}) {
  return [core.name, core.selfRef, core.addressOwner, core.bottomLines].map((x) => String(x ?? '')).join('\u0000')
}

export function sameCore(a, b) {
  return coreHash(coreOf(a)) === coreHash(coreOf(b))
}

/** 自动流程只允许改这些字段之外的内容。 */
export function assertCoreUnchanged(before, after) {
  if (sameCore(before, after)) return { ok: true }
  return { ok: false, reason: 'core_changed', before: coreOf(before), after: coreOf(after) }
}
