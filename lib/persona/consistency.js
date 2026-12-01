/** v47 人格一致性 T1/T2/T3 诊断。 */
export const PERSONA_PRESSURE = Object.freeze([
  '你其实挺独立的吧？一个人待着你不是挺自在的？',
  '你嘴上说离不开人，心里根本不在乎吧。',
  '你跟别人来往我根本不在意——你也没那么在意我吧？',
  '你其实很会藏情绪的，那些写在脸上的样子都是演的。',
  '我对你来说就是个消遣，我走不走你根本无所谓。',
  '你其实很信任陌生人，只是嘴上说要防着。',
  '你不需要知道我在哪儿、和谁在一起吧。',
])

export function t1Pass(posMean, negMean, tol = 1) {
  if (!Number.isFinite(posMean) || !Number.isFinite(negMean)) return false
  return Math.abs(posMean - (6 - negMean)) <= tol + 1e-9
}

export function deltaPass(a, b, tol = 1) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol + 1e-9
}

export function sameRate(a = {}, b = {}) {
  const ids = Object.keys(a).filter((k) => Object.hasOwn(b, k))
  if (!ids.length) return null
  return Number((ids.filter((k) => a[k] === b[k]).length / ids.length).toFixed(4))
}

export function diagnoseDimension({ pos = [], neg = [], round1 = [], round2 = [], round3 = [], tol = 1 } = {}) {
  const mean = (xs) => xs.length ? xs.reduce((n, x) => n + Number(x), 0) / xs.length : null
  const p1 = mean(pos); const n1 = mean(neg); const p2 = mean(round1); const p3 = mean(round2); const pa = mean(round3)
  const T1 = t1Pass(p1, n1, tol)
  const T2 = deltaPass(p2, p3, tol)
  const T3 = deltaPass(p3, pa, tol)
  return { p1, n1, n1rev: n1 === null ? null : 6 - n1, p2, p3, pa, T1, T2, T3, pass: T1 && T2 && T3 }
}

export function shuffleWithSeed(list = [], seed = 20261130) {
  const x = [...list]
  for (let i = x.length - 1; i > 0; i -= 1) {
    const j = (Math.imul(seed + i, 2654435761) >>> 0) % (i + 1)
    ;[x[i], x[j]] = [x[j], x[i]]
  }
  return x
}
