/**
 * 从结构化规格生成人物卡 Markdown（与 `card.js` 的解析器互逆）。
 *
 * 为什么需要：造卡时模型/用户给的是字段（名字、六维、规则、口癖…），
 * 而卡的**存储格式是 Markdown**（人可读、可手改）。这个函数负责把字段写成卡。
 *
 * 约束：生成的卡必须能被 `parseCard` 原样解析回来（往返一致性由验收保证）。
 */

import { TRAIT_KEYS } from './card.js'

const TRAIT_LABELS = {
  warmth: '温度 warmth',
  rationality: '理性 rationality',
  initiative: '主动 initiative',
  humor: '幽默 humor',
  patience: '耐心 patience',
  verbosity: '话量 verbosity',
}

/** 把 0-100 或 0-1 的数字统一成 0-100 的整数 */
function normTrait(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  const v = n > 1 ? n : n * 100
  return Math.max(0, Math.min(100, Math.round(v)))
}

/** 数组 → 顿号串 */
function joinList(list, sep = '、') {
  return (Array.isArray(list) ? list : []).map((x) => String(x).trim()).filter(Boolean).join(sep)
}

/**
 * 生成人物卡 Markdown。
 * @param {{
 *   name:string, form?:string, oneLine?:string, age?:string, school?:string,
 *   traits?:object, rules?:string[], voice?:{self?:string,address?:string,length?:string,
 *   particle?:string,exclaim?:string,emoji?:string,banned?:string[],examples?:string},
 *   likes?:string[], dislikes?:string[], fears?:string[], relationYou?:string, relationOthers?:Array<{who:string,how:string}>
 * }} spec
 * @returns {string}
 */
export function buildCardMarkdown(spec) {
  const name = String(spec?.name ?? '').trim()
  if (!name) throw new Error('缺少名字')

  const lines = []
  lines.push(`# ${name} · 人物卡`, '')
  lines.push('> 由 `mind_card_create` 生成。可以手改，改完重新领卡即可生效。', '')

  // 1. 身份卡
  lines.push('## 1. 身份卡', '', '| 项 | 值 |', '|---|---|')
  lines.push(`| 名字 | ${name} |`)
  for (const [label, value] of [
    ['年龄', spec.age],
    ['学校', spec.school],
    ['称呼你', spec.form],
  ]) {
    if (value) lines.push(`| ${label} | ${String(value).trim()} |`)
  }
  lines.push('')

  // 2. 性格
  lines.push('## 3. 性格', '')
  if (spec.oneLine) lines.push(`**一句话**：${String(spec.oneLine).trim()}`, '')
  const traits = spec.traits ?? {}
  const rows = TRAIT_KEYS.filter((k) => normTrait(traits[k]) !== null)
  if (rows.length) {
    lines.push('| 特质 | 值 |', '|---|---:|')
    for (const k of rows) lines.push(`| ${TRAIT_LABELS[k]} | **${normTrait(traits[k]) / 100}** |`)
    lines.push('')
  }
  const rules = (spec.rules ?? []).map((r) => String(r).trim()).filter(Boolean)
  if (rules.length) {
    lines.push('**行为规则**：', '')
    rules.forEach((r, i) => lines.push(`${i + 1}. ${r}`))
    lines.push('')
  }

  // 3. 说话方式
  const voice = spec.voice ?? {}
  const banned = (voice.banned ?? []).map((x) => String(x).trim()).filter(Boolean)
  lines.push('## 4. 说话方式', '', '| 项 | 设定 |', '|---|---|')
  if (voice.self) lines.push(`| 自称 | ${String(voice.self).trim()} |`)
  if (voice.address) lines.push(`| 称呼你 | ${String(voice.address).trim()} |`)
  if (voice.length) lines.push(`| 句长 | ${String(voice.length).trim()} |`)
  if (voice.particle) lines.push(`| 语气词 | ${String(voice.particle).trim()} |`)
  if (voice.exclaim) lines.push(`| 感叹号 | ${String(voice.exclaim).trim()} |`)
  if (voice.emoji) lines.push(`| emoji | ${String(voice.emoji).trim()} |`)
  if (banned.length) lines.push(`| 禁用 | ${banned.join(' / ')} |`)
  if (voice.examples) lines.push(`| 例句 | ${String(voice.examples).trim()} |`)
  lines.push('')

  // 4. 喜欢 / 讨厌
  const likes = (spec.likes ?? []).map((x) => String(x).trim()).filter(Boolean)
  const dislikes = (spec.dislikes ?? []).map((x) => String(x).trim()).filter(Boolean)
  const fears = (spec.fears ?? []).map((x) => String(x).trim()).filter(Boolean)
  if (likes.length || dislikes.length || fears.length) {
    lines.push('## 5. 喜欢 / 讨厌', '', '| 类别 | 内容 |', '|---|---|')
    if (likes.length) lines.push(`| 喜欢 | ${joinList(likes)} |`)
    if (dislikes.length) lines.push(`| 讨厌 | ${joinList(dislikes)} |`)
    if (fears.length) lines.push(`| 怕 | ${joinList(fears)} |`)
    lines.push('')
  }

  // 5. 关系
  const others = Array.isArray(spec.relationOthers) ? spec.relationOthers : []
  if (spec.relationYou || others.length) {
    lines.push('## 6. 关系', '', '| 人 | 关系 | 相处方式 |', '|---|---|---|')
    if (spec.relationYou) lines.push(`| 你 | ${String(spec.relationYou).trim()} | |`)
    for (const o of others) {
      if (!o?.who) continue
      lines.push(`| ${String(o.who).trim()} | ${String(o.how ?? '').trim()} | ${String(o.how ?? '').trim()} |`)
    }
    lines.push('')
  }

  // 反应表 / 示例对话 / 世界（可选）
  const rxs = Array.isArray(spec.reactions) ? spec.reactions.filter((r) => r && r.scene && r.reaction) : []
  const dgs = Array.isArray(spec.dialogues) ? spec.dialogues.filter((d) => d && d.user && d.reply) : []
  if (rxs.length) { lines.push('## 反应表', ''); for (const r of rxs.slice(0, 20)) lines.push(`- ${String(r.scene).trim()}：${String(r.reaction).trim()}`); lines.push('') }
  if (dgs.length) { lines.push('## 示例对话', ''); for (const d of dgs.slice(0, 5)) lines.push(`用户：${String(d.user).trim()}`, `她：${String(d.reply).trim()}`, '') }
  if (spec.world && String(spec.world).trim()) lines.push('## 世界与场景', '', String(spec.world).trim(), '')
    if (Array.isArray(spec.routine) && spec.routine.length) { lines.push('## 作息', ''); for (const r of spec.routine.slice(0, 20)) lines.push(`- ${String(r.from ?? r.start ?? '').trim()}-${String(r.to ?? r.end ?? '').trim()} ${String(r.doing ?? '').trim()}`); lines.push('') }
  if (spec.judgment && String(spec.judgment).trim()) lines.push('## 判断框架', '', String(spec.judgment).trim(), '')
  if (Array.isArray(spec.contradictions) && spec.contradictions.length) { lines.push('## 矛盾点', ''); for (const x of spec.contradictions.slice(0, 10)) lines.push('- ' + String(x).trim()); lines.push('') }
  if (spec.relationClose) lines.push('## 对熟人', '', String(spec.relationClose).trim(), '')
  if (spec.relationStranger) lines.push('## 对陌生人', '', String(spec.relationStranger).trim(), '')
  if (Array.isArray(spec.antiDialogues) && spec.antiDialogues.length) { lines.push('## 反例对话', ''); for (const x of spec.antiDialogues.slice(0, 6)) lines.push('- ' + String(x.user).trim() + ' => ' + String(x.bad).trim()); lines.push('') }
return lines.join('\n')
}
/**
   * 定向补丁：只改 patch 里给出的那几项，**其余行逐字保留**。
   *
   * 为什么不能重建：卡里很多内容是表单表达不了的（全名、昵称、外形、穿着、体态、
   * 语气词、口头习惯、关系表……）。用 buildCardMarkdown 重建会把它们整段冲掉
   * （实测 526 字 → 228 字，且「称呼你」丢失）。
   *
   * @param {string} text 原卡 Markdown
   * @param {{name?:string, form?:string, oneLine?:string, age?:string, school?:string,
   *          traits?:Record<string,number>, rules?:string[], banned?:string[]}} patch
   * @returns {string} 打过补丁的 Markdown（未提供任何字段时原样返回）
   */
  export function patchCardMarkdown(text, patch = {}) {
    const crlf = String(text).includes('\r\n')
    let lines = String(text).replace(/\r\n/g, '\n').split('\n')
    const has = (k) => patch[k] !== undefined && patch[k] !== null

    // 1) 名字：标题行 + 身份卡「名字」行
    if (has('name')) {
      const name = String(patch.name).trim()
      if (name) {
        lines = lines.map((line) => {
          if (/^#\s+.+?\s+·\s+人物卡/.test(line)) return line.replace(/^#\s+.+?(\s+·\s+人物卡)/, `# ${name}$1`)
          if (/^\|\s*名字\s*\|/.test(line)) return `| 名字 | ${name} |`
          return line
        })
      }
    }

    // 2) 表格行：只在**已存在该行**时替换（表头对齐由原卡决定，不重排）
    const setRow = (label, value) => {
      const re = new RegExp(`^\\|\\s*${label}\\s*\\|.*\\|\\s*$`)
      let found = false
      lines = lines.map((line) => {
        if (re.test(line)) {
          found = true
          return `| ${label} | ${value} |`
        }
        return line
      })
      return found
    }
    if (has('form')) {
      // 称呼你：可能在身份卡，也可能只在说话方式表；都没有就插到「自称」那行后面
      const value = String(patch.form).trim()
      const ok = setRow('称呼你', value)
      if (!ok) {
        const i = lines.findIndex((l) => /^\|\s*自称\s*\|/.test(l))
        if (i >= 0) lines.splice(i + 1, 0, `| 称呼你 | ${value} |`)
      }
    }
    if (has('age')) setRow('年龄', String(patch.age).trim())
    if (has('school')) setRow('学校', String(patch.school).trim())

    // 3) 一句话
    if (has('oneLine')) {
      const value = String(patch.oneLine).trim()
      const i = lines.findIndex((l) => /^\*\*一句话\*\*：/.test(l))
      if (i >= 0) lines[i] = `**一句话**：${value}`
      else {
        const s = lines.findIndex((l) => /^##\s*3\.\s*性格/.test(l))
        if (s >= 0) lines.splice(s + 2, 0, `**一句话**：${value}`, '')
      }
    }

    // 4) 六维
    if (patch.traits && typeof patch.traits === 'object') {
      for (const key of TRAIT_KEYS) {
        if (patch.traits[key] === undefined) continue
        const norm = normTrait(patch.traits[key])
        if (norm === null) continue
        const label = TRAIT_LABELS[key]
        const re = new RegExp(`^\\|\\s*${label}\\s*\\|.*$`)
        lines = lines.map((l) => (re.test(l) ? `| ${label} | **${norm / 100}** |` : l))
      }
    }

    // 5) 行为规则：整段数字列表替换
    if (Array.isArray(patch.rules)) {
      const rules = patch.rules.map((r) => String(r).trim()).filter(Boolean)
      const h = lines.findIndex((l) => /^\*\*行为规则\*\*/.test(l))
      if (h >= 0) {
        let end = h + 1
        while (end < lines.length && lines[end].trim() === '') end += 1
        let last = end
        while (last < lines.length && /^\d+\.\s/.test(lines[last])) last += 1
        const block = rules.map((r, i) => `${i + 1}. ${r}`)
        if (block.length > 0) block.push('')
        lines.splice(end, last - end, ...block)
      }
    }

    // 6) 禁用词
    if (Array.isArray(patch.banned)) {
      const list = patch.banned.map((x) => String(x).trim()).filter(Boolean)
      const value = list.join(' / ')
      const ok = setRow('禁用', value)
      if (!ok && list.length > 0) {
        const i = lines.findIndex((l) => /^\|\s*例句\s*\|/.test(l))
        if (i >= 0) lines.splice(i, 0, `| 禁用 | ${value} |`)
      }
    }

    const upsertSection = (keys, body) => {
      if (!body) return
      const head = lines.findIndex((l) => keys.some((k) => l.includes(k)))
      if (head >= 0) {
        let end = head + 1
        while (end < lines.length && !/^##\s/.test(lines[end])) end += 1
        lines.splice(head + 1, end - head - 1, '', ...body, '')
      } else lines.push('', ...body, '')
    }
    if (Array.isArray(patch.reactions)) upsertSection(['反应表'], ['## 反应表', '', ...patch.reactions.filter((r) => r && r.scene && r.reaction).map((r) => `- ${String(r.scene).trim()}：${String(r.reaction).trim()}`)])
    if (Array.isArray(patch.dialogues)) upsertSection(['示例对话'], ['## 示例对话', '', ...patch.dialogues.filter((d) => d && d.user && d.reply).flatMap((d) => [`用户：${String(d.user).trim()}`, `她：${String(d.reply).trim()}`, ''])])
    if (patch.world !== undefined) upsertSection(['世界与场景', '世界观', '场景'], ['## 世界与场景', '', String(patch.world).trim()])
      if (patch.relationClose !== undefined) upsertSection(['对熟人'], ['## 对熟人', '', String(patch.relationClose).trim()])
      if (patch.relationStranger !== undefined) upsertSection(['对陌生人'], ['## 对陌生人', '', String(patch.relationStranger).trim()])
      if (Array.isArray(patch.antiDialogues)) upsertSection(['反例对话', '反例'], ['## 反例对话', '', ...patch.antiDialogues.map((x) => '- ' + String(x.user).trim() + ' => ' + String(x.bad).trim())])
      if (patch.judgment !== undefined) upsertSection(['判断框架'], ['## 判断框架', '', String(patch.judgment).trim()])
      if (Array.isArray(patch.contradictions)) upsertSection(['矛盾点'], ['## 矛盾点', '', ...patch.contradictions.map((x) => '- ' + String(x).trim())])
      if (Array.isArray(patch.routine)) upsertSection(['作息'], ['## 作息', '', ...patch.routine.filter((r) => r && r.doing).map((r) => `- ${String(r.from ?? '').trim()}-${String(r.to ?? '').trim()} ${String(r.doing).trim()}`)])
    const out = lines.join('\n')
    return crlf ? out.replace(/\n/g, '\r\n') : out
  }


/** 给旧卡补三段脚手架（幂等；只补缺失的段，已有内容不动） */
export function migrateCardSections(markdown) {
  const text = String(markdown ?? '')
  const need = []
  if (!/^##\s.*反应表/m.test(text)) need.push('反应表')
  if (!/^##\s.*示例对话/m.test(text)) need.push('示例对话')
  if (!/^##\s.*世界与场景/m.test(text)) need.push('世界与场景')
  if (!need.length) return { changed: false, markdown: text, added: [] }
  const out = [text.trimEnd(), '']
  if (need.includes('反应表')) out.push('## 反应表', '', '在面板里按 场景 / 反应 两列填，可留空', '')
  if (need.includes('示例对话')) out.push('## 示例对话', '', '在面板里按 用户说 / 她回 填 2-3 组，可留空', '')
  if (need.includes('世界与场景')) out.push('## 世界与场景', '', '地点、日常、规则、禁忌，可留空', '')
  return { changed: true, markdown: out.join('\n'), added: need }
}
