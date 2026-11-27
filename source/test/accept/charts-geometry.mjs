#!/usr/bin/env node
/** T18 图表几何边界。 */
import { linePoints, barWidths, donutArcs, heatOpacity } from '../../lib/charts-geometry.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('GEO-1 折线：空/单点/正常', () => {
  assert(!linePoints([]).ok && !linePoints([1]).ok, 'empty')
  const r = linePoints([1, 2, 3])
  assert(r.ok && r.points.length === 3 && r.min === 1 && r.max === 3, JSON.stringify(r))
})
check('GEO-2 条形：0 值/负数/最大', () => {
  const r = barWidths([{ value: 0 }, { value: -2 }, { value: 4 }], 200)
  assert(r.ok && r.widths[0] === 1 && r.widths[1] === 100 && r.widths[2] === 200, JSON.stringify(r))
})
check('GEO-3 环形：最多 5 类/百分比', () => {
  const r = donutArcs([{ value: 1 }, { value: 3 }])
  assert(r.ok && r.arcs[0].percent === 25 && r.arcs[1].percent === 75, JSON.stringify(r))
  assert(donutArcs(Array.from({ length: 8 }, () => ({ value: 1 }))).arcs.length === 5, 'slice')
})
check('GEO-4 热力透明：0/上限', () => {
  assert(heatOpacity(0, 10) === 0, 'zero')
  assert(heatOpacity(10, 10) === 1, 'max')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
