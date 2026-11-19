/**
 * 关系修复建议：只给可执行的下一步，不替用户判断。
 */
export function repairTips(relations = []) {
  const tips = []
  for (const r of relations) {
    const kind = String(r.kind ?? 'friend')
    const strength = Number(r.strength ?? 0.5)
    const label = String(r.label ?? r.subject_ref ?? '对方')
    if (strength < 0.3) {
      tips.push({ subject: label, level: 'low', text: '先别急着解释：问一句「你现在最在意哪一点」，听完再回应。' })
    } else if (strength < 0.5 && ['partner', 'beloved', 'family'].includes(kind)) {
      tips.push({ subject: label, level: 'medium', text: '关系有点紧：先做一件具体的小事（带饭/顺路/记得他说过的事），别用长解释。' })
    } else if (kind === 'rival') {
      tips.push({ subject: label, level: 'medium', text: '对抗关系：先划清边界，再决定要不要修复；不必强行亲近。' })
    } else if (strength >= 0.7) {
      tips.push({ subject: label, level: 'good', text: '关系稳：可以直接说需求，不用绕。' })
    }
  }
  if (!tips.length) tips.push({ subject: '', level: 'none', text: '还没有足够的关系数据；先记几次真实互动。' })
  return tips
}
