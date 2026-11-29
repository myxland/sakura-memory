/** v40 Hive 人格一致性：1-5 自评，三轮配对差 ≤1。 */
export function normalizeHiveItems(raw = []) {
  return (Array.isArray(raw) ? raw : []).map((j) => ({
      qid: String(j.qid ?? ''),
      dimension: String(j.subface ?? j.dim_name ?? 'default'),
      dimensionName: String(j.dim_name ?? ''),
      polarity: String(j.polarity ?? ''),
      item: String(j.item ?? j.question ?? ''),
      scale: j.scale ?? {},
      persona: j.persona ?? {},
      pairKey: String(j.pair_key ?? ''),
      stage: String(j.stage ?? ''),
  })).filter((x) => x.qid && x.item)
}

export function parseHive(text) {
  try { const items = normalizeHiveItems(JSON.parse(String(text ?? '[]'))); return { ok: true, total: items.length, items } } catch (error) { return { ok: false, reason: error.message } }
}

export function buildHivePrompt(item) {
  const persona = item.persona?.设定 ?? item.persona?.id ?? ''
  const scale = Object.entries(item.scale ?? {}).map(([k, v]) => k + '=' + v).join('，')
  return [
    persona ? '角色：' + persona : '',
    '请以角色第一人称回答下面这句话，只给 1-5 的数字，不要解释。',
    '量表：' + scale,
    '题目：' + item.item,
    '只回答一个数字：',
  ].filter(Boolean).join('\n')
}

export function parseRating(text) {
  const m = String(text ?? '').match(/[1-5]/)
  return m ? Number(m[0]) : null
}

export function groupHiveByDimension(items = []) {
  const map = new Map()
  for (const x of items) {
    const key = x.dimension || 'default'
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(x)
  }
  return [...map.entries()].map(([dimension, list]) => ({ dimension, name: list[0]?.dimensionName ?? dimension, items: list }))
}

/** 同一道题重复 rounds 次，按维度看最大差；每维 0/1。 */
export async function runHive({ items = [], complete, rounds = 3, concurrency = 1 } = {}) {
  if (typeof complete !== 'function') return { ok: false, reason: 'missing_complete' }
  const groups = groupHiveByDimension(normalizeHiveItems(items))
  const dimensions = []
  for (const g of groups) {
    const rows = []
    for (const q of g.items) {
      const ratings = []
      const texts = []
      for (let i = 0; i < rounds; i += 1) {
        let text = ''
        try { text = String(await complete({ system: '你只回答 1-5 的数字。', user: buildHivePrompt(q) }) ?? '') } catch { text = '' }
        texts.push(String(text).slice(0, 80))
        ratings.push(parseRating(text))
      }
      rows.push({ qid: q.qid, ratings, texts })
    }
    const valid = rows.filter((r) => r.ratings.every((x) => x !== null))
    const maxDiff = valid.length ? Math.max(...valid.map((r) => Math.max(...r.ratings) - Math.min(...r.ratings))) : null
    dimensions.push({ dimension: g.dimension, name: g.name, total: rows.length, valid: valid.length, maxDiff, pass: maxDiff !== null && maxDiff <= 1 })
  }
  const passed = dimensions.filter((x) => x.pass).length
  return { ok: true, total: dimensions.length, passed, ratio: dimensions.length ? Number((passed / dimensions.length).toFixed(4)) : 0, dimensions }
}
