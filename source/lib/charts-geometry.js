/** T18 图表几何：纯函数，供 UI 算法对照与单测。 */
export function linePoints(values = [], { width = 320, height = 120, pad = 18 } = {}) {
  const list = (values ?? []).map(Number).filter(Number.isFinite)
  if (list.length < 2) return { ok: false, points: [], min: 0, max: 0 }
  const min = Math.min(...list); const max = Math.max(...list); const span = max - min || 1
  const x = (i) => pad + (i / (list.length - 1)) * (width - pad * 2)
  const y = (v) => height - pad - ((v - min) / span) * (height - pad * 2)
  return { ok: true, points: list.map((v, i) => [x(i), y(v)]), min, max }
}

export function barWidths(items = [], maxWidth = 200) {
  const list = (items ?? []).filter((x) => Number.isFinite(Number(x.value)))
  if (!list.length) return { ok: false, widths: [] }
  const max = Math.max(...list.map((x) => Math.abs(Number(x.value))), 1)
  return { ok: true, widths: list.map((x) => Math.max(1, Math.abs(Number(x.value)) / max * maxWidth)) }
}

export function donutArcs(items = [], { maxSlices = 5 } = {}) {
  const list = (items ?? []).filter((x) => Number(x.value) > 0).slice(0, maxSlices)
  const total = list.reduce((n, x) => n + Number(x.value), 0)
  if (!list.length || total <= 0) return { ok: false, arcs: [] }
  let acc = 0
  return { ok: true, total, arcs: list.map((x) => { const from = acc; acc += Number(x.value); return { label: x.label, from, to: acc, percent: Number((Number(x.value) / total * 100).toFixed(1)) } }) }
}

export function heatOpacity(value, max) {
  const v = Number(value) || 0; const m = Number(max) || 1
  if (v <= 0) return 0
  return Number(Math.min(1, 0.15 + 0.85 * v / m).toFixed(3))
}
