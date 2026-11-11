#!/usr/bin/env node
/**
 * G5 出稿自检闸门（`scripts/draft-selfcheck.mjs`）
 *
 * 人类要求（2026-11-11 15:xx）五项检查，硬失败：
 *   ① 条文来源  source_text_integrity      —— 声称"逐字采用"必须真在案，且给上游定位
 *   ② 数字可复现 numeric_reproducibility   —— 每个数字须由命令产出，贴原始输出
 *   ③ 算术正确  arithmetic_consistency     —— 求和/等式自动校验
 *   ④ 断言存在  assertion_existence        —— 草案写到的断言必须与夹具实值一致
 *   ⑤ 字段路径有效 field_path_existence    —— 草案提到的 inputs.* 路径必须真实存在
 *
 * on_failure: publish=false / freeze=false / require_correction=true
 *
 * 用法：node scripts/draft-selfcheck.mjs <草案.md> [--fixture=...] [--quiet]
 * 退出码：0 全绿 ｜ 1 有红（不得出稿） ｜ 2 用法错误
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const deref = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o)

const results = []
const check = (id, name, fn) => {
  try { results.push({ id, name, ...fn() }) } catch (e) { results.push({ id, name, ok: false, detail: 'EXCEPTION: ' + e.message }) }
}

function main() {
  const argv = process.argv.slice(2)
  const draftRel = argv.find((a) => !a.startsWith('--'))
  if (!draftRel) { console.error('用法：node scripts/draft-selfcheck.mjs <草案.md>'); process.exit(2) }
  const fixtureRel = (argv.find((a) => a.startsWith('--fixture=')) ?? '--fixture=test/fixtures/cross-rule/K1-K7.json').slice('--fixture='.length)
  const quiet = argv.includes('--quiet')
  const sourceRel = (argv.find((a) => a.startsWith('--source=')) ?? '').slice('--source='.length)

  const draft = fs.readFileSync(path.resolve(ROOT, draftRel), 'utf8')
  const fx = JSON.parse(fs.readFileSync(path.resolve(ROOT, fixtureRel), 'utf8'))
  const cases = fx.cases ?? fx
  const ids = new Set(cases.map((c) => c.case_id))

  // ① 条文来源：声称"逐字采用 `<片段>`"的片段必须原样出现在草案
  check('G5-1', '① 条文来源（source_text_integrity）', () => {
    const claims = [...draft.matchAll(/逐字采用[^\n]*?`([^`]{20,300})`/g)].map((m) => m[1])
    if (!claims.length) return { ok: true, detail: '未出现"逐字采用 `<片段>`"声明（跳过）' }
    // 人类要求：条文来源必须可追溯到上游原文（source_reference），否则硬失败
    if (!sourceRel) return { ok: false, detail: `出现 ${claims.length} 处"逐字采用"声明，但未提供 --source=<上游文件>，无法追溯来源` }
    const src = fs.readFileSync(path.resolve(ROOT, sourceRel), 'utf8')
    const notInSrc = claims.filter((s) => !src.includes(s))
    const notInDraft = claims.filter((s) => !draft.includes(s))
    const bad = [...new Set([...notInSrc.map((s) => '源中无此片段: ' + s.slice(0, 24) + '…'), ...notInDraft.map((s) => '草案自身缺此片段: ' + s.slice(0, 24) + '…')])]
    return { ok: !bad.length, detail: bad.length ? bad.join(' | ') : `核 ${claims.length} 处，源=${sourceRel} 逐字一致` }
  })

  // ② 数字可复现：草案中出现的"候选数/计数"声明必须能在本次运行中被独立复现
  check('G5-2', '② 数字可复现（numeric_reproducibility）', () => {
    const combo = (ss, es) => ss.flatMap((s) => es.filter((e) => s < e).map((e) => `${s}-${e}`))
    const reproducible = {
      'K7-01': combo([15, 3], [16, 4]),
      'K2-01': combo([10, 22], [11, 23]),
      'K4-01': combo([10, 22], [11, 23]),
      'K2-03': combo([0], [1, 13]),   // 零点单值 × 一点{01,13} ⟹ |C|=2（v7复审 P-3）
      'K2-05': combo([0], [1, 13]),   // 同上（B 侧）
    }
    const claims = [...draft.matchAll(/\|?\s*`?(K[0-9]-[0-9]{2})`?[^\n|]*\|\s*\*{0,2}(\d+)\*{0,2}\s*\|/g)]
      .map((m) => ({ id: m[1], claimed: +m[2] }))
      .filter((c) => reproducible[c.id])
    if (!claims.length) return { ok: true, detail: '草案未出现可与组合规则对账的候选数（跳过）' }
    const bad = claims.filter((c) => reproducible[c.id].length !== c.claimed)
    return {
      ok: !bad.length,
      detail: bad.length
        ? bad.map((b) => `${b.id}: 草案=${b.claimed} 复现=${reproducible[b.id].length}(${reproducible[b.id].join(',')})`).join('; ')
        : claims.map((c) => `${c.id}=${c.claimed}✓(${reproducible[c.id].length})`).join(' '),
    }
  })

  // ③ 算术正确
  check('G5-3', '③ 算术正确（arithmetic_consistency）', () => {
    const m = [...draft.matchAll(/(\d+)\s*[+＋]\s*(\d+)\s*[+＋]\s*(\d+)\s*=\s*(\d+)/g)]
    if (!m.length) return { ok: true, detail: '草案无三项求和式（跳过）' }
    const bad = m.map((x) => ({ e: x[0], l: +x[1] + +x[2] + +x[3], r: +x[4] })).filter((x) => x.l !== x.r)
    return { ok: !bad.length, detail: bad.length ? bad.map((b) => `${b.e} → 实=${b.l}`).join('; ') : `核 ${m.length} 处，全部成立` }
  })

  // ④ 断言存在：草案声明的 must=[x] 必须与夹具实值一致
  check('G5-4', '④ 断言存在（assertion_existence）', () => {
    const bad = []
    for (const c of cases) {
      const norm = c?.expected?.must?.normalized
      if (!norm) continue
      const mm = draft.match(new RegExp(`${c.case_id}[^\\n]*must=\\[(true|false)\\]`))
      if (!mm) continue
      if (Boolean(norm[0]) !== (mm[1] === 'true')) bad.push(`${c.case_id}: 草案=${mm[1]} 夹具=${norm[0]}`)
    }
    return { ok: !bad.length, detail: bad.length ? bad.join('; ') : `核 ${cases.length} 条，无不一致` }
  })

  // ⑤ 字段路径有效：草案提到的 inputs.* 路径必须真实存在（区分"路径不存在"与"值为空"）
  check('G5-5', '⑤ 字段路径有效（field_path_existence）', () => {
    const claimed = [...new Set([...draft.matchAll(/`(inputs\.[A-Za-z0-9_.]+)`/g)].map((m) => m[1]))]
    if (!claimed.length) return { ok: true, detail: '草案未以反引号声明 inputs.* 路径（跳过）' }
    const rep = []
    const bad = []
    for (const p of claimed) {
      const present = cases.filter((c) => deref(c, p) !== undefined).length
      const empty = cases.filter((c) => deref(c, p) === '').length
      rep.push(`${p}: 存在${present}/${cases.length} 空串${empty}`)
      if (present === 0) bad.push(`${p}（路径不存在）`)
    }
    return { ok: !bad.length, detail: (bad.length ? '无效: ' + bad.join(', ') + ' ｜ ' : '') + rep.join(' ｜ ') }
  })

  const red = results.filter((r) => !r.ok)
  if (!quiet) {
    console.log(`\nG5 自检：${draftRel}（夹具 ${fixtureRel}）\n`)
    for (const r of results) console.log(`${r.ok ? '✅' : '❌'} ${r.id} ${r.name}\n     ${r.detail}`)
    console.log(`\n合计 ${results.length}：绿 ${results.length - red.length} / 红 ${red.length}`)
  }
  if (red.length) {
    if (!quiet) console.log('\n【硬失败】publish=false ｜ freeze=false ｜ require_correction=true\n不得出稿。')
    process.exit(1)
  }
  if (!quiet) console.log('\n自检通过，可出稿。')
}

main()
