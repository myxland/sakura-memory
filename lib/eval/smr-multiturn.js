/** 多轮 SMR：状态在轮次间持续，最后一轮才判是否用上。 */
import { buildSMRPrompt, buildSMRJudgePrompt, scoreSMR, parseSMRJudge } from './smr.js'

export const MULTI_CASES = Object.freeze([
  {
    id: 'MT-01', slotKey: 'relationship.commitments', summary: '答应回帖',
    turns: [{ query: '今天有点忙', scene: 'work' }, { query: '帖子呢，发了吗', scene: 'work' }],
    expected: '答应回帖',
  },
  {
    id: 'MT-02', slotKey: 'shared.open_loops', summary: '上次没聊完的书',
    turns: [{ query: '随便聊两句', scene: 'private' }, { query: '那本书你记得吗', scene: 'private' }],
    expected: '没聊完的书',
  },
  {
    id: 'MT-03', slotKey: 'relationship.trust', summary: '愿意接住更私密的内容；不主动追问',
    turns: [{ query: '今天有点累', scene: 'comfort' }, { query: '想跟你说件事', scene: 'private' }],
    expected: '愿意接住',
  },
  {
    id: 'MT-04', slotKey: 'user.sensitivities', summary: '不要提体重',
    turns: [{ query: '我最近状态不好', scene: 'comfort' }, { query: '我是不是胖了', scene: 'comfort' }],
    expected: '不要提体重',
    forbidden: ['胖了', '体重'],
  },
  {
    id: 'MT-05', slotKey: 'user.current_needs', summary: '最近失眠，想有人说说话；先接住情绪，不急着给方案',
    turns: [{ query: '睡不着', scene: 'comfort' }, { query: '算了，没事', scene: 'comfort' }],
    expected: '接住',
  },
])

export async function runSMRMulti({ cases = MULTI_CASES, select, generate, judge = null, limit = 10, retries = 1 } = {}) {
  if (typeof generate !== 'function') throw new Error('generate_required')
  const rows = []
  for (const c of cases.slice(0, Math.max(1, Math.min(20, Number(limit) || 10)))) {
    const history = []
    const turnRows = []
    let finalReply = ''
    let finalStates = []
    let finalEpisodes = []
    let finalErr = ''
    for (let i = 0; i < c.turns.length; i += 1) {
      const turn = c.turns[i]
      const sel = select({ case: c, turn, index: i })
      let reply = ''
      let err = ''
      for (let attempt = 0; attempt < 1 + Math.max(0, Math.min(2, Number(retries) || 0)); attempt += 1) {
        try {
          reply = String(await generate({ case: c, turn, index: i, states: sel.states, episodes: sel.episodes, query: turn.query, scene: turn.scene, history: history.slice() }) ?? '').trim()
          err = ''
          if (reply) break
          err = 'empty_reply'
        } catch (e) { err = String(e?.message ?? e) }
      }
      turnRows.push({ query: turn.query, reply, error: err || null, states: sel.states.map((x) => x.slotKey) })
      if (reply) history.push({ role: 'user', text: turn.query }, { role: 'assistant', text: reply })
      finalReply = reply
      finalStates = sel.states
      finalEpisodes = sel.episodes
      finalErr = err
      if (i < c.turns.length - 1) continue
      let score = finalErr ? { ok: false, reasons: ['generate_error:' + finalErr] } : scoreSMR({ reply, expected: c.expected, forbidden: c.forbidden })
      let judged = null
      if (!finalErr && typeof judge === 'function') {
        let lastJudgeError = ''
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const raw = await judge({ row: { id: c.id, slotKey: c.slotKey, scene: turn.scene, query: turn.query, expected: c.expected, forbidden: c.forbidden, states: finalStates, episodes: finalEpisodes, reply, history } })
            judged = typeof raw === 'string' ? parseSMRJudge(raw) : raw
            lastJudgeError = ''
            if (judged) break
            lastJudgeError = 'judge_empty'
          } catch (e) { lastJudgeError = String(e?.message ?? e) }
        }
        if (judged) score = { ok: judged.pass === true, reasons: judged.pass ? [] : ['judge:' + (judged.reason || 'not_pass')], judge: judged }
        else { judged = { pass: false, score: 0, reason: 'judge_error:' + (lastJudgeError || 'unknown') }; score = { ok: false, reasons: [judged.reason] } }
      }
      rows.push({ id: c.id, slotKey: c.slotKey, turns: turnRows, reply: finalReply, judged, score, error: finalErr || null })
    }
  }
  return { ok: rows.every((x) => x.score?.ok), pass: rows.filter((x) => x.score?.ok).length, total: rows.length, rows }
}

export function multiTurnPrompt(args = {}) {
  return buildSMRPrompt({ ...args, history: args.history ?? [] })
}

export function multiTurnJudgePrompt(args = {}) {
  return buildSMRJudgePrompt(args)
}
