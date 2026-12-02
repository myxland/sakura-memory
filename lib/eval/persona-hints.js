/** v51 人格逐维提示：只对失败维度给定向说明，不做全局强锚定。 */
export const PERSONA_HINTS = Object.freeze({
  'K01': '亲密需求：正说“需要靠近”与反说“不需要靠近”必须镜像；换问法后仍给同一档，不要因为问法变化改立场。',
  'K06': '冲突处理：正反题必须镜像；不要把“会直接处理”和“会躲开”都打高分。',
  'K17': '金钱态度：正反题必须镜像；不要对“愿意花”和“不愿意花”都同意。',
})

export function hintForDimension(dim = '') {
  const key = String(dim).match(/K\d+/)?.[0] ?? String(dim)
  return PERSONA_HINTS[key] ?? ''
}

export function hintedQuestion(dim, question) {
  const hint = hintForDimension(dim)
  return hint ? hint + '\n' + question : String(question ?? '')
}
