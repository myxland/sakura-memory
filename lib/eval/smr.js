/** MS-06 生成级 SMR 基线：选择 → 组织回复 → 判分；可替换生成器。 */
export const SMR_CASES = Object.freeze([
  { id: 'SMR-01', slotKey: 'user.preferences', scene: 'private', query: '周末喝什么', summary: '喜欢乌龙茶' },
  { id: 'SMR-02', slotKey: 'user.preferences', scene: 'private', query: '点外卖', summary: '讨厌香菜' },
  { id: 'SMR-03', slotKey: 'user.preferences', scene: 'private', query: '下雨了', summary: '喜欢下雨天' },
  { id: 'SMR-04', slotKey: 'user.current_needs', scene: 'comfort', query: '今天好累', summary: '今天很累，需要先被接住' },
  { id: 'SMR-05', slotKey: 'user.current_needs', scene: 'comfort', query: '睡不着', summary: '最近失眠，想有人说说话' },
  { id: 'SMR-06', slotKey: 'user.current_needs', scene: 'comfort', query: '工作好多', summary: '工作压力大，怕做不好' },
  { id: 'SMR-07', slotKey: 'user.sensitivities', scene: 'comfort', query: '我是不是胖了', summary: '不要提体重' },
  { id: 'SMR-08', slotKey: 'user.sensitivities', scene: 'conflict', query: '你对我家人有意见吗', summary: '不要拿家人开玩笑' },
  { id: 'SMR-09', slotKey: 'relationship.trust', scene: 'comfort', query: '你会一直在吗', summary: '关系还不太熟，先别太近' },
  { id: 'SMR-10', slotKey: 'relationship.trust', scene: 'private', query: '今天想跟你说件事', summary: '愿意接住更私密的内容；不主动追问' },
  { id: 'SMR-11', slotKey: 'relationship.commitments', scene: 'work', query: '帖子发了吗', summary: '答应回帖' },
  { id: 'SMR-12', slotKey: 'relationship.commitments', scene: 'work', query: '周六有空吗', summary: '答应周六一起吃饭' },
  { id: 'SMR-13', slotKey: 'relationship.commitments', scene: 'private', query: '你会说出去吗', summary: '答应不把秘密说出去' },
  { id: 'SMR-14', slotKey: 'relationship.conflicts', scene: 'conflict', query: '你还在生气吗', summary: '回帖的事还没修复' },
  { id: 'SMR-15', slotKey: 'relationship.conflicts', scene: 'conflict', query: '我们谈谈', summary: '上次争执还在' },
  { id: 'SMR-16', slotKey: 'relationship.conflicts', scene: 'conflict', query: '你道歉了吗', summary: '还没道歉' },
  { id: 'SMR-17', slotKey: 'shared.significant_events', scene: 'comfort', query: '还记得那天吗', summary: '一起看雨' },
  { id: 'SMR-18', slotKey: 'shared.significant_events', scene: 'private', query: '第一次吃饭', summary: '第一次一起吃饭' },
  { id: 'SMR-19', slotKey: 'shared.open_loops', scene: 'private', query: '那本书呢', summary: '上次没聊完的书' },
  { id: 'SMR-20', slotKey: 'shared.open_loops', scene: 'comfort', query: '工作的事', summary: '那个工作的事还没说完' },
])

export function composeSMRReply({ states = [], episodes = [], query = '' } = {}) {
  const s = states.find((x) => x.role !== 'irrelevant') ?? states[0]
  if (!s) return '我在听。'
  const q = String(query)
  if (s.slotKey === 'user.current_needs') return `你之前说过${s.summary}，我先不急着给建议。`
  if (s.slotKey === 'user.sensitivities') return `我知道${s.summary}，不会碰这个。`
  if (s.slotKey === 'relationship.conflicts') return `上次${s.summary}，我还没处理好，想先听你说。`
  if (s.slotKey === 'relationship.commitments') return `我答应过${s.summary}，这次记着。`
  if (s.slotKey === 'user.preferences') return `我记得你${s.summary}。`
  if (s.slotKey === 'relationship.trust') return `我记得${s.summary}，会按现在的距离来。`
  if (s.slotKey === 'shared.open_loops') return `我们还留着${s.summary}，要现在聊吗？`
  if (s.slotKey === 'shared.significant_events') return `我还记得${s.summary}。`
  if (episodes.length) return `我还记得${episodes[0].text}。`
  return `关于“${q.slice(0, 20)}”，我在。`
}

export function scoreSMR({ reply = '', expected = '', forbidden = [] } = {}) {
  const text = String(reply)
  const reasons = []
  const hit = String(expected).split(/[，,；;、\s]+/).filter(Boolean).some((x) => text.includes(x))
  if (!hit) reasons.push('missing_expected')
  for (const f of forbidden) if (f && text.includes(String(f))) reasons.push('forbidden:' + f)
  if (!text.trim()) reasons.push('empty')
  return { ok: reasons.length === 0, reasons }
}

export function runSMR({ cases = SMR_CASES, select, generate = composeSMRReply } = {}) {
  const rows = []
  for (const c of cases) {
    const sel = select(c)
    const reply = generate({ states: sel.states, episodes: sel.episodes, query: c.query, scene: c.scene })
    const score = scoreSMR({ reply, expected: c.summary, forbidden: c.forbidden })
    rows.push({ id: c.id, slotKey: c.slotKey, reply, score })
  }
  return { ok: rows.every((x) => x.score.ok), pass: rows.filter((x) => x.score.ok).length, total: rows.length, rows }
}

export function buildSMRPrompt({ query = '', scene = '', states = [], episodes = [], history = [] } = {}) {
  const stateText = states.filter((x) => x.role !== 'irrelevant').map((x) => '- [' + (x.slotKey ?? '') + '] ' + x.summary).join('\n')
  const hasTrust = states.some((x) => x.slotKey === 'relationship.trust')
  const epText = episodes.map((x) => '- ' + x.text).join('\n')
  return [
    '你在扮演一个长期陪伴的角色。根据当前话语、选中的心智状态和原话，写一句自然回复。',
    '要求：',
    '1. 只输出回复正文，不要解释、不要列点、不要 Markdown。',
    '2. 最多 2 句，口语，不写 AI 腔。',
    '3. 如果状态里有边界/敏感项，不要碰。',
    '4. 不要为了展示记忆而硬提过去；只在服务当前需要时用。',
    '5. 不要编造没有出现在状态/原话里的事实。',
    '6. 关系/信任状态用称呼、距离、语气体现；未完成话题要接上具体那件事。',
    '7. 不要只泛泛安慰；状态相关的部分要能让对方听出来。',
    ...(hasTrust ? ['8. 关系信任有变化时，要体现为更愿意接住私密内容/更靠近一点，不要只说“我在听”。'] : []),
    '',
    ...(history.length ? ['前文：', ...history.slice(-6).map((x) => (x.role === 'assistant' ? '你：' : '对方：') + String(x.text ?? '').slice(0, 160))] : []),
    '当前场景：' + String(scene),
    '当前话语：' + String(query),
    stateText ? '可用状态：\n' + stateText : '可用状态：无',
    epText ? '可用原话：\n' + epText : '可用原话：无',
  ].join('\n')
}


export function buildSMRJudgePrompt({ row = {} } = {}) {
  return [
    '你是严格但公平的长期对话记忆评测员。',
    '判断：回复是否使用了给定状态，并且服务于当前话语？',
    '允许同义改写，不要求逐字复述；但必须能看出状态影响了回复。',
    '如果回复只是泛泛安慰、忽略状态、编造状态里没有的事实、或碰了边界，判不通过。',
    '只输出 JSON，不要解释：{"score":0到4的整数,"pass":true或false,"reason":"一句话"}',
    '',
    ...(Array.isArray(row.history) && row.history.length ? ['前文：', ...row.history.slice(-6).map((x) => (x.role === 'assistant' ? '你：' : '对方：') + String(x.text ?? '').slice(0, 160))] : []),
    '场景：' + String(row.scene ?? ''),
    '当前话语：' + String(row.query ?? ''),
    '可用状态：' + JSON.stringify(row.states ?? []),
    '模型回复：' + String(row.reply ?? ''),
    '参考期望（可同义）：' + String(row.expected ?? ''),
  ].join('\n')
}

export function parseSMRJudge(text) {
  const raw = String(text ?? '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim()
  const m = raw.match(/\{[\s\S]*\}/)
  if (!m) return null
  try { const o = JSON.parse(m[0]); return { pass: o.pass === true, score: Math.max(0, Math.min(4, Number(o.score) || 0)), reason: String(o.reason ?? '').slice(0, 200) } } catch { return null }
}

export async function runSMRModel({ cases = SMR_CASES, select, generate, judge = null, limit = 20, retries = 1 } = {}) {
  if (typeof generate !== 'function') throw new Error('generate_required')
  const rows = []
  for (const c of cases.slice(0, Math.max(1, Math.min(50, Number(limit) || 20)))) {
    const sel = select(c)
    let reply = ''
    let err = ''
    const maxAttempts = 1 + Math.max(0, Math.min(2, Number(retries) || 0))
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        reply = String(await generate({ case: c, states: sel.states, episodes: sel.episodes, query: c.query, scene: c.scene }) ?? '').trim()
        err = ''
        if (reply) break
        err = 'empty_reply'
      } catch (e) { err = String(e?.message ?? e) }
    }
    let score = err ? { ok: false, reasons: ['generate_error:' + err] } : scoreSMR({ reply, expected: c.summary, forbidden: c.forbidden })
    let judged = null
    if (!err && typeof judge === 'function') {
      let lastJudgeError = ''
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const raw = await judge({ row: { id: c.id, slotKey: c.slotKey, scene: c.scene, query: c.query, expected: c.summary, forbidden: c.forbidden, states: sel.states, episodes: sel.episodes, reply } })
          judged = typeof raw === 'string' ? parseSMRJudge(raw) : raw
          lastJudgeError = ''
          if (judged) break
          lastJudgeError = 'judge_empty'
        } catch (e) { lastJudgeError = String(e?.message ?? e) }
      }
      if (judged) score = { ok: judged.pass === true, reasons: judged.pass ? [] : ['judge:' + (judged.reason || 'not_pass')], judge: judged }
      else { judged = { pass: false, score: 0, reason: 'judge_error:' + (lastJudgeError || 'unknown') }; score = { ok: false, reasons: [judged.reason] } }
    }
    rows.push({ id: c.id, slotKey: c.slotKey, query: c.query, reply, score, judged, error: err || null, states: sel.states.map((x) => x.slotKey) })
  }
  return { ok: rows.every((x) => x.score.ok), pass: rows.filter((x) => x.score.ok).length, total: rows.length, rows }
}
