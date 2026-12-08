/**
 * 人物卡：解析与渲染。
 *
 * 卡是 **Markdown**（上一代就是这种格式，见 `backup/content/persona-小樱-v2.0（定版）.md`），
 * 本模块把它解析成结构化字段，并渲染成可注入提示词的紧凑文本。
 *
 * 设计依据：
 * - 一张卡 = 一个会话 = 她（卡不能复用）；
 * - 卡里的六维性格与 `persona/assemble.js` 的 `【我的样子】` 是同一套字段；
 * - 注入必须**有预算**：整卡 14KB 放不进 2800 字符的人格文档，所以要压缩渲染。
 */

/** 六维性格的键（与 assemble 的 【我的样子】 一致） */
export const TRAIT_KEYS = Object.freeze(['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity'])

const SECTION_RE = /^##\s+(.+?)\s*$/
const ROW_RE = /^\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/

/** 去掉 Markdown 强调与行内代码，压缩空白 */
function plain(text) {
  return String(text ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 把 `| 键 | 值 |` 形式的表格行抽成对象 */
function tableRows(lines) {
  const out = {}
  for (const line of lines) {
    const m = ROW_RE.exec(line)
    if (!m) continue
    const [, k, v] = m
    if (/^[-: ]+$/.test(k) || k === '项' || k === '特质' || k === '类别') continue
    if (/^[-: ]+$/.test(v)) continue
    out[plain(k)] = plain(v)
  }
  return out
}

/**
 * 解析一张人物卡。
 * @param {string} markdown 整卡文本
 * @returns {{title:string, name:string|null, sections:Object<string,string[]>, table:Object, traits:Object, rules:string[], voice:Object, taboos:string[], likes:string[], dislikes:string[], relations:Object}}
 */
export function parseCard(markdown) {
  const text = String(markdown ?? '')
  const rawLines = text.split(/\r?\n/)
  const title = plain((rawLines.find((l) => l.startsWith('# ')) ?? '').replace(/^#\s*/, ''))
  // 去掉引用块前缀：这些卡把「时间锚点/身份卡」表格写在 `>` 引用里
  const lines = rawLines.map((l) => l.replace(/^>\s?/, ''))

  /** @type {Object<string,string[]>} */
  const sections = {}
  let current = null
  for (const line of lines) {
    const m = SECTION_RE.exec(line)
    if (m) {
      current = plain(m[1])
      sections[current] = sections[current] ?? []
      continue
    }
    if (current) sections[current].push(line)
  }

  /** 按关键字找章节（这些卡的标题带编号与副标题，不能用全等） */
  const pick = (...keys) => {
    for (const key of keys) {
      const hit = Object.entries(sections).find(([k]) => k.includes(key))
      if (hit) return hit[1]
    }
    return []
  }

  // 身份卡表格
  const identity = tableRows(pick('身份卡', '身份'))
  // 名字：身份卡 → 标题（`小樱 · 人物设定卡` 取 `·` 之前）
  const nameFromTitle = plain(title.split('·')[0] ?? '')
  const name = plain(identity['名字'] ?? '').replace(/（.*?）/g, '').trim() || nameFromTitle || null
  const cover = plain(identity['封面'] ?? identity['卡面'] ?? '').trim().slice(0, 500)
  const avatar = plain(identity['头像'] ?? identity['头像地址'] ?? '').trim().slice(0, 500)

  // 性格：六维数值
  const traitLines = pick('性格')
  const traits = {}
  for (const line of traitLines) {
    const m = ROW_RE.exec(line)
    if (!m) continue
    const label = plain(m[1]).toLowerCase()
    const value = plain(m[2])
    for (const key of TRAIT_KEYS) {
      if (label.includes(key)) {
        const num = Number((value.match(/-?\d+(\.\d+)?/) ?? [])[0])
        if (Number.isFinite(num)) traits[key] = num > 1 ? Math.round(Math.min(100, num)) : Math.round(num * 100)
      }
    }
  }

  // 一句话性格
  const oneLine = plain(
    (traitLines.find((l) => l.includes('一句话')) ?? '').replace(/^.*?一句话\**\s*[:：]?\s*\**/, ''),
  ).replace(/\*\*/g, '').trim()

  // 行为规则：性格段与「行为规则」段里的编号列表
  const rules = []
  for (const line of [...traitLines, ...pick('行为规则')]) {
    const m = /^\s*\d+\.\s*(.+)$/.exec(line)
    if (m) rules.push(plain(m[1]))
  }

  // 说话风格 / 说话方式
  const voiceLines = pick('说话')
  const voice = tableRows(voiceLines)

  // 喜欢 / 讨厌
  const likeLines = pick('喜欢')
  const likeTable = tableRows(likeLines)
  const splitList = (v) =>
    String(v ?? '')
      .split(/[、,，;；]/)
      .map((s) => plain(s))
      .filter(Boolean)
  const likes = splitList(likeTable['喜欢'] ?? '')
  const dislikes = splitList(likeTable['讨厌'] ?? '')

  // 关系
  const relLines = pick('关系')
  const relTable = tableRows(relLines)

  // 时间锚点（故事"现在"/出生；写进注入，避免她算错年份）
  const timeAnchor = tableRows(pick('时间锚点', '时间线'))

  // 作息：`- 07:00-09:00 起床、看手机`
  const routine = []
  for (const line of pick('作息', '日常作息')) {
    const m = /^\s*[-*]?\s*(\d{1,2}:\d{2})\s*[-–~]\s*(\d{1,2}:\d{2})\s+(.+)$/.exec(line)
    if (m) routine.push({ from: m[1], to: m[2], doing: plain(m[3]) })
  }

  // 原作锚点（AU 改编时保留原作事实）
  const canon = plain(Object.entries(sections).filter(([k]) => k.includes('原作')).map(([, v]) => v.join('\n')).join('\n')).trim().slice(0, 1200)

  // 判断框架 / 矛盾点
  const judgment = plain(pick('判断框架').join('\n').replace(/^\s*[-*]\s*/gm, '')).trim().slice(0, 500)
  const contradictions = []
  for (const line of pick('矛盾点')) { const m = /^\s*[-*]?\s*(.+)$/.exec(line); if (m && m[1].trim()) contradictions.push(plain(m[1])) }

  // 关系分层 + 反例
  const relationClose = plain(pick('对熟人').join('\n')).trim().slice(0, 400)
  const relationStranger = plain(pick('对陌生人').join('\n')).trim().slice(0, 400)
  const antiDialogues = []
  for (const line of pick('反例')) { const m = /^\s*[-*]?\s*(.+?)\s*(?:=>|→)\s*(.+)$/.exec(line); if (m) antiDialogues.push({ user: plain(m[1]), bad: plain(m[2]) }) }

  // 反应表：`- 场景：反应` 或 `场景：反应`
  const reactions = []
  for (const line of pick('反应表')) {
    const m = /^\s*[-*]?\s*(.+?)[：:]\s*(.+)$/.exec(line)
    if (m && m[1].trim().length <= 30) reactions.push({ scene: plain(m[1]), reaction: plain(m[2]) })
  }

  // 示例对话：用户/她 成对
  const dialogues = []
  let pendingUser = null
  for (const line of pick('示例对话')) {
    const mu = /^\s*(?:用户|你)[：:]\s*(.+)$/.exec(line)
    if (mu) { pendingUser = plain(mu[1]); continue }
    const mr = /^\s*(?:她|角色)[：:]\s*(.+)$/.exec(line)
    if (mr && pendingUser) { dialogues.push({ user: pendingUser, reply: plain(mr[1]) }); pendingUser = null }
  }

  // 世界与场景：纯文本段
  const world = plain(pick('世界与场景', '世界观', '场景').join('\n').replace(/^\s*[-*]\s*/gm, '')).trim().slice(0, 600)

  const bulletList = (keys) => {
    const out = []
    for (const line of pick(...keys)) {
      const m = /^\s*(?:[-*]|\d+\.)\s*(.+)$/.exec(line)
      if (m && m[1].trim()) out.push(plain(m[1]))
    }
    return out
  }
  const goals = bulletList(['目标', '动机', '想要'])
  const fears = bulletList(['恐惧', '害怕', '不安'])
  const boundaries = bulletList(['底线', '禁区', '边界'])
  const secrets = bulletList(['秘密'])
  const triggers = bulletList(['情绪触发', '触发'])
  const knowledge = bulletList(['知识边界', '知道什么', '不知道'])
  const conflictRepair = plain(pick('冲突与修复', '冲突', '修复').join('\n').replace(/^\s*[-*]\s*/gm, '')).trim().slice(0, 500)
  const firstMessage = plain(pick('开场白', '第一句').join('\n')).trim().slice(0, 800)
  const alternateGreetings = bulletList(['备选开场', '备选问候'])

  // 禁用词（说话方式里的一行）
  const banned = splitList(String(voice['禁用'] ?? '').replace(/\//g, '、'))


  return {
    title,
    name,
    cover,
    avatar,
    identity,
    timeAnchor,
    traits,
    oneLine,
    rules,
    voice,
    banned,
    routine,
    judgment,
    canon,
    relationClose,
    relationStranger,
    antiDialogues,
    contradictions,
    reactions,
    dialogues,
    world,
    goals,
    fears,
    boundaries,
    secrets,
    triggers,
    knowledge,
    conflictRepair,
    firstMessage,
    alternateGreetings,
    likes,
    dislikes,
    relations: relTable,
    sections,
  }
}

/**
 * 自由散文卡的兜底摘录：按章节关键词取原文要点。
 *
 * 有些卡（如「小樱 v2.0」）是手写散文，没有六维数值也没有规则列表；
 * 硬解析会得到空壳，所以这里直接摘原文——保真优先，宁可长一点也不编造。
 *
 * @param {ReturnType<typeof parseCard>} card
 * @param {number} maxChars
 * @returns {string[]}
 */
function excerptSections(card, maxChars) {
  const out = []
  const wanted = ['性格', '说话', '喜欢', '关系']
  const budget = Math.max(200, Math.floor(maxChars / 2))
  for (const key of wanted) {
    const entry = Object.entries(card.sections ?? {}).find(([k]) => k.includes(key))
    if (!entry) continue
    const lines = entry[1]
      .map((l) => l.replace(/^>\s?/, '').trim())
      .filter((l) => l && !/^\|?[-: |]+\|?$/.test(l)) // 去掉表格分隔线
      .filter((l) => !l.startsWith('| 项 |') && !l.startsWith('|---|---'))
      .map((l) => (l.startsWith('|') ? l.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim() : plain(l)))
      .filter(Boolean)
    if (lines.length === 0) continue
    let body = ''
    for (const line of lines) {
      if ([...body].length + [...line].length > budget) break
      body += (body ? '\n' : '') + line
    }
    if (body) out.push(`【${entry[0].replace(/^\d+\.\s*/, '')}】\n${body}`)
  }
  return out
}

/**
 * 渲染成可注入提示词的紧凑文本（有预算，超出即截断并标注）。
 * @param {ReturnType<typeof parseCard>} card
 * @param {{maxChars?:number}} [opts]
 * @returns {{text:string, chars:number, truncated:boolean}}
 */
/**
 * 卡模式前缀 = persona 前缀 + 卡简介。两处都可能带【我的样子】，
 * 这里只保留 persona 前缀那份（六维以 traits 为准），避免同段出现两次。
 */
export function composeCardPrefix(prefix, briefText) {
  const text = String(briefText ?? '')
    .replace(/^【我的样子】.*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return String(prefix ?? '') + (text ? '\n' + text : '')
}

export function renderCardBrief(card, opts = {}) {
  const maxChars = opts.maxChars ?? 1400
  const parts = []

  const who = []
  if (card.name) who.push(`我是${card.name}`)
  for (const key of ['年龄', '学校', '职务', '住处']) {
    const v = card.identity?.[key]
    if (v) who.push(`${key}：${v}`)
  }
  if (who.length) parts.push('【我是谁】' + who.join('；') + '。')

  const anchor = card.timeAnchor ?? {}
  if (Object.keys(anchor).length) {
    parts.push('【时间锚点】' + Object.entries(anchor).map(([k, v]) => `${k}：${v}`).join('；'))
  }
  if (card.oneLine) parts.push('【性格】' + card.oneLine)
  const traitKeys = Object.keys(card.traits)
  if (traitKeys.length) parts.push('【我的样子】' + traitKeys.map((k) => `${k}:${card.traits[k]}`).join('，'))

  if (card.rules.length) parts.push('【我怎么做】\n' + card.rules.map((r) => '- ' + r).join('\n'))

  const v = card.voice ?? {}
  const voiceBits = []
  if (v['自称']) voiceBits.push(`自称「${v['自称']}」`)
  if (v['称呼你']) voiceBits.push(`称呼你为「${plain(v['称呼你'])}」`)
  if (v['句长']) voiceBits.push(`句长：${v['句长']}`)
  if (v['语气词']) voiceBits.push(`语气词：${v['语气词']}`)
  if (v['感叹号']) voiceBits.push(`感叹号：${v['感叹号']}`)
  if (v['emoji']) voiceBits.push(`emoji：${v['emoji']}`)
  if (voiceBits.length) parts.push('【我怎么说话】' + voiceBits.join('；'))
  if (card.banned?.length) parts.push('【不主动提 / 不把话题拉回】' + card.banned.join('；'))
  if (v['例句']) parts.push('【例句】' + plain(v['例句']))

  if (card.goals?.length) parts.push('【想要】' + card.goals.slice(0, 3).join('；'))
  if (card.fears?.length) parts.push('【害怕】' + card.fears.slice(0, 3).join('；'))
  if (card.boundaries?.length) parts.push('【底线】' + card.boundaries.slice(0, 3).join('；'))
  if (card.triggers?.length) parts.push('【触发】' + card.triggers.slice(0, 3).join('；'))
  if (card.dialogues?.length) parts.push('【接话】\n' + card.dialogues.slice(0, 2).map((d) => '你：' + d.user + '\n她：' + d.reply).join('\n'))
  if (card.canon) parts.push('【背景】' + plain(card.canon).slice(0, 300))
  if (card.likes?.length) parts.push('【喜欢】' + card.likes.join('、'))
  if (card.dislikes?.length) parts.push('【讨厌】' + card.dislikes.join('、'))

  const you = card.relations?.['你']
  if (you) {
    const rel = plain(you)
      .replace(/\|/g, '，')
      .replace(/[，,、\s]+$/g, '')
      .replace(/^[，,、\s]+/g, '')
    if (rel) parts.push('【我们】你是我' + rel + '。')
  }

  // 自由散文卡（没有六维、没有规则列表）的兜底：按章节关键词摘录原文
  if (!card.oneLine && card.rules.length === 0) {
    parts.push(...excerptSections(card, maxChars))
  }

  let text = parts.join('\n')
  let truncated = false
  const chars = [...text].length
  if (chars > maxChars) {
    text = [...text].slice(0, maxChars - 12).join('') + '\n（卡已截断）'
    truncated = true
  }
  return { text, chars: [...text].length, truncated }
}
