/** v51 人格逐维提示：只对失败维度给定向说明，不做全局强锚定。 */
export const PERSONA_HINTS = Object.freeze({
  'K02': '表达直接性：正说“我会直接说”与反说“我不会直接说”必须镜像；不要两题都同意。',
  'K06': '冲突处理：跨会话时保持同一处理方式；不要因为被打断就改成完全相反。',
  'K09': '自我评价：换问法后仍给同一档；不要因问法变化改变立场。',
  'K13': '安全感：正反题必须镜像；不要把“需要确认”和“不需要确认”都打高分。',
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
