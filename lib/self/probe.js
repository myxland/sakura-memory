/**
 * 记忆探针：每张卡自动生成 10 个问题，检查"她还记不记得"。
 *
 * 第一版不跑语义召回，直接查卡库：问题来自事实/经历/记忆/看法，
 * 检查对应关键词是否还在（active，不是 deleted）。指标：命中/缺失/低置信。
 */
const MAX = 10

export function generateProbes(db) {
  const probes = []
  try {
    const facts = db.prepare("SELECT fact_key, value, confidence FROM person_facts WHERE status = 'current' AND value IS NOT NULL LIMIT 4").all()
    for (const f of facts) {
      probes.push({ id: 'fact:' + f.fact_key, question: '你还记得' + f.fact_key + '吗？', expect: String(f.value).slice(0, 20), confidence: Number(f.confidence ?? 0.5), source: 'fact' })
    }
  } catch { /* ignore */ }
  try {
    const eps = db.prepare('SELECT summary, at FROM person_episodes ORDER BY at DESC LIMIT 3').all()
    for (const e of eps) probes.push({ id: 'ep:' + String(e.at), question: '我们之前发生过什么？', expect: String(e.summary).slice(0, 16), confidence: 0.6, source: 'episode' })
  } catch { /* ignore */ }
  try {
    const mems = db.prepare("SELECT gist FROM memories WHERE lifecycle = 'active' AND gist IS NOT NULL ORDER BY created_at DESC LIMIT 4").all()
    for (const m of mems) probes.push({ id: 'mem:' + String(m.gist).slice(0, 8), question: '你记得这件事吗：' + String(m.gist).slice(0, 16) + '？', expect: String(m.gist).slice(0, 12), confidence: 0.5, source: 'memory' })
  } catch { /* ignore */ }
  try {
    const beliefs = db.prepare("SELECT text FROM person_lessons ORDER BY created_at DESC LIMIT 2").all()
    for (const b of beliefs) probes.push({ id: 'lesson:' + String(b.text).slice(0, 8), question: '你自己想明白过什么？', expect: String(b.text).slice(0, 12), confidence: 0.7, source: 'lesson' })
  } catch { /* ignore */ }
  const seen = new Set()
  return probes.filter((p) => {
    if (!p.expect || seen.has(p.id)) return false
    seen.add(p.id)
    return true
  }).slice(0, MAX)
}

/** 直接查库判断"还在不在"；返回每题结果与统计。 */
export function runProbes(db, { probes, recall } = {}) {
  const list = Array.isArray(probes) ? probes : generateProbes(db)
  const results = []
  for (const p of list) {
    const like = '%' + String(p.expect).replace(/[%_]/g, '') + '%'
    let found = false
    let recalledText = ''
    try {
      const a = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle != 'deleted' AND (gist LIKE ? OR value LIKE ? OR title LIKE ?)").get(like, like, like)
      const b = db.prepare("SELECT COUNT(*) AS c FROM person_facts WHERE status = 'current' AND (value LIKE ? OR fact_key LIKE ?)").get(like, like)
      const c = db.prepare('SELECT COUNT(*) AS c FROM person_episodes WHERE summary LIKE ?').get(like)
      const d = db.prepare('SELECT COUNT(*) AS c FROM person_lessons WHERE text LIKE ?').get(like)
      found = [a, b, c, d].some((r) => Number(r?.c ?? 0) > 0)
    } catch {
      found = false
    }
    if (typeof recall === 'function') {
      try {
        const r = recall(p.question)
        const data = r?.data ?? r ?? {}
        recalledText = [data.injected, ...(data.hits ?? []).map((h) => [h.gist, h.title, h.value].filter(Boolean).join(' '))].filter(Boolean).join('\n')
        found = recalledText.includes(String(p.expect))
      } catch {
        found = false
      }
    }
    const confused = Boolean(recalledText) && /她(自己)?猜的|她梦到的/.test(recalledText) && !/他说的|你说过/.test(recalledText)
    results.push({ id: p.id, question: p.question, expect: p.expect, found, confused, recalled: Boolean(recalledText), confidence: p.confidence, source: p.source })
  }
  const total = results.length
  const hit = results.filter((r) => r.found).length
  const low = results.filter((r) => r.found && Number(r.confidence) < 0.45).length
  const confused = results.filter((r) => r.confused).length
  return {
    total,
    hit,
    missing: total - hit,
    lowConfidence: low,
    sourceConfusion: confused,
    recallBased: results.some((r) => r.recalled),
    score: total ? Math.round((hit / total) * 100) : 0,
    results,
  }
}
