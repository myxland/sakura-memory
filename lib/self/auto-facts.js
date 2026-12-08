const IMPORTANCE = {
  'preference.like': 0.6,
  'preference.dislike': 0.6,
  'profile.city': 0.75,
  'profile.birthday': 0.85,
  'profile.age': 0.7,
  'profile.job': 0.75,
}

/** 用户明确要求记住的句子；比自动抽取更高。 */
export function extractExplicitMemoryCommands(text) {
  const s = String(text ?? '')
  const re = /(?:你(?:要|得|务必|千万)?(?:记得|记着|记住|记一下|别忘(?:了)?|不要忘(?:了)?)|(?:^|[，。！？\s])(?:记得|记着|记住|记一下|帮我记(?:一下|着)?|别忘(?:了)?|不要忘(?:了)?)|(?:一定要|千万|务必)(?:记得|记住))[：:，, ]*([^。！？\n]{2,120})/g
  const out = []
  let m
  while ((m = re.exec(s))) {
    const body = m[1].trim()
    if (!body) continue
    if (/[吗么？?]$/.test(body)) continue
    const start = Math.max(0, m.index - 20)
    out.push({
      text: s.slice(start, Math.min(s.length, m.index + m[0].length + 20)).trim(),
      gist: body.slice(0, 40),
      quote: m[0].trim(),
      importance: 0.9,
      explicit: true,
      sensitivity: 'personal',
    })
    if (out.length >= 2) break
  }
  return out
}
/** 显式事实抽取：只认第一人称明确句，不猜。 */
const PATTERNS = [
  { re: /我(?:很|挺|特别|超|最|好)?(?:喜欢|爱)([^，。！？；,.!?;:]{1,30})/g, key: 'preference.like', gist: (m) => '喜欢 ' + m[1].trim() },
  { re: /我(?:很|挺|特别|超|最|好)?不喜欢([^，。！？；,.!?;:]{1,30})/g, key: 'preference.dislike', gist: (m) => '不喜欢 ' + m[1].trim() },
  { re: /我住在([^，。！？；,.!?;:]{1,30})/g, key: 'profile.city', gist: (m) => '住在 ' + m[1].trim() },
  { re: /我的生日(?:是|在)([^，。！？；,.!?;:]{1,30})/g, key: 'profile.birthday', gist: (m) => '生日 ' + m[1].trim() },
  { re: /我今年\s*([0-9一二三四五六七八九十百]{1,3})\s*岁/g, key: 'profile.age', gist: (m) => '年龄 ' + m[1].trim() },
  { re: /我在([^，。！？；,.!?;:]{1,30})(?:工作|上班)/g, key: 'profile.job', gist: (m) => '在 ' + m[1].trim() + ' 工作' },
]

export function extractExplicitFacts(text) {
  const s = String(text ?? '')
  const out = []
  const seen = new Set()
  for (const p of PATTERNS) {
    p.re.lastIndex = 0
    let m
    while ((m = p.re.exec(s))) {
      const sentence = s.slice(Math.max(0, m.index - 20), Math.min(s.length, m.index + m[0].length + 20)).trim()
      const quote = m[0].trim()
      const gist = p.gist(m).slice(0, 40)
      const key = p.key + ':' + quote
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ text: sentence, gist, quote, factKey: p.key, value: m[1].trim().slice(0, 60), importance: IMPORTANCE[p.key] ?? 0.55, sensitivity: 'personal' })
      if (out.length >= 3) return out
    }
  }
  return out.slice(0, 3)
}
