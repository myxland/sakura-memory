/**
 * 线索召回：在字面相关性之外，补人、地点、情绪、联想四条线索。
 *
 * 只读 memories；返回带分数与命中原因的候选；允许空结果（不硬塞）。
 */
import { decryptField } from './store.js'

const NEG = ['难过', '生气', '吵架', '失望', '累', '哭', '害怕', '焦虑', '委屈', '烦躁']
const POS = ['开心', '高兴', '喜欢', '笑', '温柔', '安心', '期待', '好吃', '好玩']

function scoreText(text, query) {
  const s = String(text ?? '')
  const q = String(query ?? '').trim()
  if (!q || q.length < 2) return 0
  let n = 0
  for (let i = 0; i + 1 < q.length; i += 1) {
    const bg = q.slice(i, i + 2)
    if (/^[\u4e00-\u9fa5a-zA-Z0-9]{2}$/.test(bg) && s.includes(bg)) n += 1
  }
  return n >= 1 ? Math.min(10, n * 2) : 0
}

function emotionScore(text, emotion) {
  const s = String(text ?? '')
  const neg = NEG.filter((w) => s.includes(w)).length
  const pos = POS.filter((w) => s.includes(w)).length
  if (emotion === 'low' || emotion === 'negative') return neg * 2 - pos
  if (emotion === 'high' || emotion === 'positive') return pos * 2 - neg
  return 0
}

/**
 * @param {object} db
 * @param {{query?:string, person?:string, place?:string, emotion?:string, limit?:number}} cue
 * @returns {Array<{id,gist,score,why:string[]}>}
 */
export function cueRecall(db, { query = '', person = '', place = '', emotion = '', limit = 3, kek = null } = {}) {
  let rows = []
  try {
    rows = db.prepare("SELECT id, gist, detail, value, importance, created_at FROM memories WHERE lifecycle = 'active' AND gist IS NOT NULL ORDER BY created_at DESC LIMIT 200").all()
  } catch {
    return []
  }
  const out = []
  for (const r of rows) {
    const open = (v) => { try { return decryptField(v, kek) } catch { return v } }
    const text = [r.gist, r.detail, r.value].map(open).filter(Boolean).join(' ')
    const why = []
    let score = Number(r.importance ?? 0.5)
    const qs = scoreText(text, query)
    if (qs) { score += qs; why.push('相关') }
    if (person && text.includes(person)) { score += 6; why.push('人物') }
    if (place && text.includes(place)) { score += 6; why.push('地点') }
    const es = emotionScore(text, emotion)
    if (es) { score += es; why.push('情绪') }
    if (!why.length) continue
    out.push({ id: r.id, gist: String(open(r.gist) ?? '').slice(0, 120), score, why })
  }
  out.sort((a, b) => b.score - a.score)
  return out.slice(0, Math.max(1, Math.min(10, Number(limit) || 3)))
}

/** 注入用一行；没有线索命中就返回空串。 */
export function cueBrief(db, opts = {}) {
  const hits = cueRecall(db, opts)
  if (!hits.length) return ''
  return '【线索·未核实】' + hits.map((h) => h.gist + '（' + h.why.join('/') + '）').join('；')
}
