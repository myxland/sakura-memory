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
import { execFileSync } from 'node:child_process'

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
  // ① 条文来源（G5-1 加固：必须带行号定位 @L<n>；删除恒真的 notInDraft 检查）
  check('G5-1', '① 条文来源（source_text_integrity）', () => {
    // 先**无条件识别**所有"逐字采用 … `片段`"声明，再分别校验长度与定位（长度限制不再参与识别）
    const MIN_FRAG = 20
    const MAX_FRAG = 300
    const all = [...draft.matchAll(/逐字采用[^\n]*?`([^`]+)`/g)].map((m) => m[1])
    const tooShort = all.filter((f) => f.length < MIN_FRAG)
    const tooLong = all.filter((f) => f.length > MAX_FRAG)
    const claims = [...draft.matchAll(/逐字采用[^\n]*?`([^`]+)`\s*@L(\d+)/g)]
      .map((m) => ({ frag: m[1], line: Number(m[2]) }))
    const noLocator = [...draft.matchAll(/逐字采用[^\n]*?`([^`]+)`(?!\s*@L\d+)/g)].map((m) => m[1])
    if (tooShort.length) return { ok: false, detail: `${tooShort.length} 处片段过短（<${MIN_FRAG} 字符，无法定位）: ${tooShort.map((x) => x.slice(0, 15)).join(' | ')}` }
    if (tooLong.length) return { ok: false, detail: `${tooLong.length} 处片段过长（>${MAX_FRAG} 字符，超出可校验范围）: ${tooLong.map((x) => x.slice(0, 15) + '…').join(' | ')}` }
    if (noLocator.length) {
      return { ok: false, detail: `${noLocator.length} 处"逐字采用"缺行号定位（须写 @L<行号>）: ${noLocator.map((x) => x.slice(0, 20) + '…').join(' | ')}` }
    }
    if (!claims.length) return { ok: true, detail: '未出现带定位的"逐字采用"声明（跳过）' }
    if (!sourceRel) return { ok: false, detail: `出现 ${claims.length} 处带定位声明，但未提供 --source=<上游文件>` }
    const src = fs.readFileSync(path.resolve(ROOT, sourceRel), 'utf8').split('\n')
    const bad = []
    for (const c of claims) {
      const at = src[c.line - 1]
      if (at === undefined) bad.push(`@L${c.line} 超出上游行数（共 ${src.length} 行）`)
      else if (!at.includes(c.frag)) bad.push(`@L${c.line} 不含该片段（实: ${at.trim().slice(0, 40)}）`)
    }
    return { ok: bad.length === 0, detail: bad.length ? bad.join('; ') : `核 ${claims.length} 处，行号定位逐一命中` }
  })

  // ② 数字可复现（G5-2 加固：必需 ID 齐全 + 唯一 + 未知 ID 拒收 + 必须有命令来源行）
  check('G5-2', '② 数字可复现（numeric_reproducibility）', () => {
    const combo = (ss, es) => ss.flatMap((s) => es.filter((e) => s < e).map((e) => `${s}-${e}`))
    const reproducible = {
      'K7-01': combo([15, 3], [16, 4]),
      'K2-01': combo([10, 22], [11, 23]),
      'K4-01': combo([10, 22], [11, 23]),
      'K2-03': combo([0], [1, 13]),
      'K2-05': combo([0], [1, 13]),
    }
    const REQUIRED_IDS = Object.keys(reproducible)
    const m = draft.match(/```candidate_counts\n([\s\S]*?)```/)
    if (!m) return { ok: false, detail: '缺少 ```candidate_counts 机器可读块 —— 候选数无法复现' }

    // 来源行：块内须有 "# command: ..." 说明数字由哪条命令产出
    const srcM = draft.match(/```candidate_counts_source\n([\s\S]*?)```/)
    if (!srcM) return { ok: false, detail: '缺少 ```candidate_counts_source 块 —— 未提供数字来源命令（G5-2 要求可复现命令）' }
    const srcLines = srcM[1].split('\n').map((l) => l.trim()).filter(Boolean)
    const cmdLines = srcLines.filter((l) => /^#\s*command:/.test(l))
    if (cmdLines.length === 0) return { ok: false, detail: 'candidate_counts_source 内缺 "# command:" 行' }
    if (cmdLines.length > 1) return { ok: false, detail: `candidate_counts_source 内 "# command:" 行 ${cmdLines.length} 条（须唯一）` }

    // G5-2 强化：**真实执行**来源命令（仅白名单），并与 candidate_counts 逐 ID 比对
    const ALLOWED_CMDS = ['node scripts/a5-recompute.mjs']
    const cmd = cmdLines[0].replace(/^#\s*command:\s*/, '').trim()
    if (!ALLOWED_CMDS.includes(cmd)) {
      return { ok: false, detail: `来源命令不在白名单（允许：${ALLOWED_CMDS.join(' | ')}）: ${cmd}` }
    }
    const actual = new Map()
    try {
      const out = execFileSync('node', ['scripts/a5-recompute.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 })
      if (!out.trim()) return { ok: false, detail: '来源命令输出为空' }
      let parsed
      try { parsed = JSON.parse(out) } catch { return { ok: false, detail: '来源命令输出不是合法 JSON' } }
      // G5-2 schema 严格校验：结构、字段类型、未知/重复 case、额外字段，任一不合即红
      if (!Array.isArray(parsed)) return { ok: false, detail: '来源命令输出须为数组' }
      const TOP_KEYS = ['case', 'A', 'B', 'comparison', 'existing_assertion']
      const SIDE_KEYS = ['raw', 'current_normalized', 'text', 'units', 'daypart', 'candidates', 'count', 'ic', 'n1', 'n4', 'normalized', 'notes']
      const schemaProblems = []
      const outSeen = new Set()
      for (const r of parsed) {
        if (!r || typeof r !== 'object') { schemaProblems.push('输出元素非对象'); continue }
        const extraTop = Object.keys(r).filter((k) => !TOP_KEYS.includes(k))
        if (extraTop.length) schemaProblems.push(`${r.case ?? '?'}: 顶层含未允许字段 ${extraTop.join(',')}`)
        if (typeof r.case !== 'string' || !/^[A-Z0-9]+-[0-9]{2}$/.test(r.case)) schemaProblems.push(`case 名非法: ${JSON.stringify(r.case)}`)
        else if (outSeen.has(r.case)) schemaProblems.push(`${r.case}: 命令输出重复 case`)
        else outSeen.add(r.case)
        for (const side of ['A', 'B']) {
          const s = r[side]
          if (!s || typeof s !== 'object') { schemaProblems.push(`${r.case ?? '?'}.${side}: 缺失或非对象`); continue }
          const extra = Object.keys(s).filter((k) => !SIDE_KEYS.includes(k))
          if (extra.length) schemaProblems.push(`${r.case}.${side}: 含未允许字段 ${extra.join(',')}`)
          if (!('count' in s)) schemaProblems.push(`${r.case}.${side}: 缺 count 字段`)
          else if (!(typeof s.count === 'number' || s.count === null)) schemaProblems.push(`${r.case}.${side}.count 类型非法: ${typeof s.count}`)
          if (!Array.isArray(s.candidates)) schemaProblems.push(`${r.case}.${side}.candidates 非数组`)
        }
      }
      const unknownOut = [...outSeen].filter((id) => !REQUIRED_IDS.includes(id))
      if (unknownOut.length) schemaProblems.push(`命令输出含未知 case: ${unknownOut.join(',')}`)
      if (schemaProblems.length) return { ok: false, detail: '来源命令输出 schema 不合规: ' + schemaProblems.slice(0, 6).join('; ') }

      // 取"真实计算"的一侧：候选为占位符（<whole-window …>）的一侧不计
      const realSide = (x) => x && typeof x.count === 'number' && Array.isArray(x.candidates)
        && x.candidates.length > 0 && !String(x.candidates[0]).startsWith('<')
      for (const r of parsed) {
        if (realSide(r.A)) actual.set(r.case, r.A.count)
        else if (realSide(r.B)) actual.set(r.case, r.B.count)
      }
    } catch (e) {
      return { ok: false, detail: `来源命令执行失败：${String(e.message).slice(0, 120)}` }
    }

    const claims = m[1].split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const mm = l.match(/^([A-Z0-9-]+):\s*(\d+)$/)
      return mm ? { id: mm[1], claimed: +mm[2] } : { id: l, claimed: NaN }
    })
    const problems = []
    const seen = new Map()
    for (const c of claims) {
      if (Number.isNaN(c.claimed)) { problems.push(`${c.id}: 格式错（须 "ID: 数字"）`); continue }
      if (!reproducible[c.id]) { problems.push(`${c.id}: 未知 ID（不得自行声明）`); continue }
      if (seen.has(c.id)) { problems.push(`${c.id}: 重复出现 ${seen.get(c.id) + 1} 次`); continue }
      seen.set(c.id, 1)
      const real = reproducible[c.id].length
      if (real !== c.claimed) problems.push(`${c.id}: 草案=${c.claimed} 复现=${real}`)
      if (!actual.has(c.id)) problems.push(`${c.id}: 来源命令输出未覆盖（无法证明数字由命令产出）`)
      else if (actual.get(c.id) !== c.claimed) problems.push(`${c.id}: 草案=${c.claimed} 命令实测=${actual.get(c.id)}`)
    }
    for (const id of REQUIRED_IDS) if (!seen.has(id)) problems.push(`${id}: 必需 ID 缺失`)
    return { ok: problems.length === 0, detail: problems.length ? problems.join('; ') : `${REQUIRED_IDS.length} 个 ID 齐全且与命令实测一致（命令：${cmd}）` }
  })

  // ③ 算术正确
  // ③ 算术正确（G5-3 加固：必须存在求和式；支持任意项数；逐式校验）
  check('G5-3', '③ 算术正确（arithmetic_consistency）', () => {
    // 匹配 "a + b [+ c ...] = d"，项数 ≥ 2
    const sums = [...draft.matchAll(/(\d+)\s*[+＋]\s*(\d+(?:\s*[+＋]\s*\d+)*)\s*=\s*(\d+)/g)]
      .map((m) => ({ expr: m[0].trim(), terms: [Number(m[1]), ...m[2].split(/\s*[+＋]\s*/).map(Number)], rhs: Number(m[3]) }))
    if (sums.length === 0) {
      return { ok: false, detail: '草案未出现任何求和式 —— G5-3 要求存在且可校验（不得以删除求和式绕过）' }
    }
    const bad = sums.filter((x) => x.terms.reduce((p, c) => p + c, 0) !== x.rhs)
    return {
      ok: bad.length === 0,
      detail: bad.length ? bad.map((x) => `${x.expr}（实=${x.terms.reduce((p, c) => p + c, 0)}）`).join('; ') : `核 ${sums.length} 处求和（项数 ${[...new Set(sums.map((x) => x.terms.length))].join('/')}），全部成立`,
    }
  })

  // ④ 断言存在：草案声明的 must=[x] 必须与夹具实值一致
  // D-5 修复：夹具要求了 must.normalized 的，草案**必须**出现且取值一致；缺失即红（原实现 continue 放行）
  // ④ 断言存在（G5-4 加固：must + must_not 双向；重复行/自相矛盾即红）
  check('G5-4', '④ 断言存在（assertion_existence）', () => {
    // 解析草案断言表：| <case> | must=[x] | must_not=[y] |
    const rows = new Map()
    const dup = []
    for (const line of draft.split('\n')) {
      const m = line.match(/^\|\s*([A-Z0-9]+-[0-9]{2})\s*\|([^|]*)\|([^|]*)\|?/)
      if (!m) continue
      const id = m[1]
      const mustCell = m[2]
      const notCell = m[3] ?? ''
      const mustM = mustCell.match(/must=\[(true|false)\]/)
      const notM = notCell.match(/must_not=\[(true|false)\]/)
      if (!mustM && !notM) continue
      const rec = { must: mustM ? mustM[1] === 'true' : undefined, mustNot: notM ? notM[1] === 'true' : undefined }
      if (rows.has(id)) { dup.push(id); continue }
      rows.set(id, rec)
    }

    const problems = []
    // Q1 收口：数据模型约定 normalized 为**单元素数组**；出现多元素即数据异常，必须红
    for (const c of cases) {
      for (const [field, arr] of [['must', c?.expected?.must?.normalized], ['must_not', c?.expected?.must_not?.normalized]]) {
        if (Array.isArray(arr) && arr.length > 1) problems.push(`${c.case_id}: ${field}.normalized 含 ${arr.length} 个元素（约定为单元素，需逐项比较逻辑）`)
      }
    }
    if (dup.length) problems.push('重复声明 case: ' + [...new Set(dup)].join(','))
    let requiredMust = 0
    let requiredNot = 0
    for (const c of cases) {
      const must = c?.expected?.must?.normalized
      const mustNot = c?.expected?.must_not?.normalized
      const rec = rows.get(c.case_id)
      if (must) {
        requiredMust += 1
        const want = Boolean(must[0])
        if (!rec || rec.must === undefined) problems.push(`${c.case_id}: 夹具要求 must.normalized=${want}，草案未声明`)
        else if (rec.must !== want) problems.push(`${c.case_id}: must 草案=${rec.must} 夹具=${want}`)
      }
      if (mustNot) {
        requiredNot += 1
        const want = Boolean(mustNot[0])
        if (!rec || rec.mustNot === undefined) problems.push(`${c.case_id}: 夹具要求 must_not.normalized=${want}，草案未声明`)
        else if (rec.mustNot !== want) problems.push(`${c.case_id}: must_not 草案=${rec.mustNot} 夹具=${want}`)
      }
      if (rec && rec.must !== undefined && rec.mustNot !== undefined && rec.must === rec.mustNot) {
        problems.push(`${c.case_id}: must 与 must_not 取值相同（自相矛盾）`)
      }
    }
    return {
      ok: problems.length === 0,
      detail: problems.length ? problems.join('; ') : `must ${requiredMust} 条 + must_not ${requiredNot} 条，草案全部声明且一致，无重复无矛盾`,
    }
  })

  // ⑤ 字段路径有效：草案提到的 inputs.* 路径必须真实存在（区分"路径不存在"与"值为空"）
  // ⑤ 字段路径有效（G5-5 加固：必须声明适用 case 范围；按声明逐条校验）
  check('G5-5', '⑤ 字段路径有效（field_path_existence）', () => {
    const claimed = [...new Set([...draft.matchAll(/`(inputs\.[A-Za-z0-9_.]+)`/g)].map((m) => m[1]))]
    if (!claimed.length) return { ok: true, detail: '草案未以反引号声明 inputs.* 路径（跳过）' }

    // 适用范围声明块：
    // ```path_scope
    //   inputs.x: 全部
    //   inputs.y: K1-01,K2-01
    // ```
    const scopeBlock = draft.match(/```path_scope\n([\s\S]*?)```/)
    if (!scopeBlock) return { ok: false, detail: `声明了 ${claimed.length} 个字段路径，但缺 path_scope 块（须声明适用 case 范围）` }
    const scope = new Map()
    const scopeDup = []
    const scopeMalformed = []
    for (const line of scopeBlock[1].split('\n').map((l) => l.trim()).filter(Boolean)) {
      const m = line.match(/^([A-Za-z0-9_.]+):\s*(.+)$/)
      if (!m) { scopeMalformed.push(line.slice(0, 40)); continue }
      if (scope.has(m[1])) { scopeDup.push(m[1]); continue }   // 不接受静默覆盖
      scope.set(m[1], m[2])
    }

    const existsOn = (cid, p) => {
      const c = cases.find((x) => x.case_id === cid)
      if (!c) return false
      // 逐层检查自有属性，区分"值为 undefined"与"字段不存在"
      return p.split('.').reduce((o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined), c) !== undefined
    }
    const problems = []
    if (scopeMalformed.length) problems.push(`path_scope 存在无法解析的行: ${scopeMalformed.join(' | ')}`)
    if (scopeDup.length) problems.push(`path_scope 重复声明路径: ${[...new Set(scopeDup)].join(',')}`)
    const extra = [...scope.keys()].filter((k) => !claimed.includes(k))
    if (extra.length) problems.push(`path_scope 声明了草案未引用的路径: ${extra.join(',')}`)
    for (const p of claimed) {
      const rule = scope.get(p)
      if (!rule) { problems.push(`${p}: 未在 path_scope 声明适用范围`); continue }
      if (rule === '全部' || rule === 'all') {
        const missing = cases.filter((c) => !existsOn(c.case_id, p)).map((c) => c.case_id)
        if (missing.length) problems.push(`${p}: 声明"全部"但 ${missing.length} 条缺失（${missing.slice(0, 3).join(',')}…）`)
      } else {
        const ids = rule.split(',').map((x) => x.trim()).filter(Boolean)
        if (!ids.length) { problems.push(`${p}: 适用范围为空`); continue }
        const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i)
        if (dupIds.length) problems.push(`${p}: 范围含重复 case（${[...new Set(dupIds)].join(',')}）`)
        const unknown = ids.filter((id) => !cases.some((c) => c.case_id === id))
        if (unknown.length) problems.push(`${p}: 范围含不存在的 case（${unknown.join(',')}）`)
        const bad = ids.filter((id) => cases.some((c) => c.case_id === id) && !existsOn(id, p))
        if (bad.length) problems.push(`${p}: 声明适用但该 case 无此路径（${bad.join(',')}）`)
      }
    }
    return { ok: problems.length === 0, detail: problems.length ? problems.join('; ') : `${claimed.length} 个路径均按声明的适用范围逐一命中` }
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
