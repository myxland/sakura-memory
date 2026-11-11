/**
 * preflight 的五项检查：**纯函数**（输入 → { ok, reasons[] }）
 * 目的（PF-13）：把判定逻辑从共享可变状态里拆出来，各自可单测，改一项不牵连另一项。
 * 约定：全部为纯函数——不读 env、不读全局、不做 I/O；I/O 由调用方（preflight.mjs）完成。
 */

/** P1：单份自测输出判定
 * @param {{rel:string, code:number, out:string, allowResultForm:boolean}} input
 */
export function checkSelfTest({ rel, code, out, allowResultForm }) {
  const reasons = []
  if (code !== 0) reasons.push(`exit=${code}`)
  const totalLines = out.split('\n').filter((l) => /合计\s*\d+/.test(l))
  const resultLines = out.split('\n').filter((l) => /(^|；)\s*结果：(PASS|FAIL)/.test(l))
  const count = totalLines.length + resultLines.length
  if (count === 0) { reasons.push('无汇总行'); return { ok: false, reasons, kind: 'none' } }
  if (totalLines.length > 1 || resultLines.length > 1) { reasons.push(`同类汇总行重复（合计${totalLines.length}／结果${resultLines.length}）`); return { ok: false, reasons, kind: 'dup' } }

  if (totalLines.length === 1 && resultLines.length === 1) {
    const failFromTotal = numOf(totalLines[0], /FAIL\s*(\d+)/) ?? numOf(totalLines[0], /不符\s*(\d+)/)
    const resultPass = /结果：PASS/.test(resultLines[0])
    // 先判语义矛盾，再判格式严格性（顺序影响失败原因的可读性）
    if (resultPass !== (failFromTotal === 0)) { reasons.push('两种协议同现且互相矛盾'); return { ok: false, reasons, kind: 'conflict' } }
    // PF-09：混合协议下结果行**也**必须通过严格格式校验（尾部不得有额外文本）
    if (!/结果：PASS$/.test(resultLines[0].trim())) { reasons.push('结果行格式不严格（「结果：PASS」后有多余内容）'); return { ok: false, reasons, kind: 'conflict' } }
  }

  if (totalLines.length === 1) {
    const sum = totalLines[0]
    const total = numOf(sum, /合计\s*(\d+)/)
    const passN = numOf(sum, /PASS\s*(\d+)/) ?? numOf(sum, /符合预期\s*(\d+)/) ?? numOf(sum, /通过\s*(\d+)/)
    const failN = numOf(sum, /FAIL\s*(\d+)/) ?? numOf(sum, /不符\s*(\d+)/)
    for (const [k, re] of [['合计', /合计\s*\d+/g], ['PASS', /PASS\s*\d+/g], ['FAIL', /FAIL\s*\d+/g]]) {
      const c = countOf(sum, re)
      if (c > 1) reasons.push(`${k} 字段重复 ${c} 次`)
    }
    // PF-10：同义字段归一化后再查重（PASS/符合预期/通过 属同一语义；FAIL/不符 同理）
    const passFamily = countOf(sum, /PASS\s*\d+/g) + countOf(sum, /符合预期\s*\d+/g) + countOf(sum, /通过\s*\d+/g)
    if (passFamily > 1) reasons.push(`PASS 语义字段重复声明 ${passFamily} 次（PASS/符合预期/通过 视为同一字段）`)
    const failFamily = countOf(sum, /FAIL\s*\d+/g) + countOf(sum, /不符\s*\d+/g)
    if (failFamily > 1) reasons.push(`FAIL 语义字段重复声明 ${failFamily} 次（FAIL/不符 视为同一字段）`)
    if (failN === null) reasons.push('失败数不可解析')
    else if (failN !== 0) reasons.push(`失败数 ${failN}`)
    if (passN === null) reasons.push('PASS 数不可解析')
    else if (passN <= 0) reasons.push(`PASS 数 ${passN}（须 >0）`)
    if (total === null) reasons.push('总数不可解析')
    else if (total <= 0) reasons.push(`总数 ${total}（须 >0）`)
    if (total !== null && passN !== null && failN !== null && passN + failN !== total) reasons.push(`PASS+FAIL≠总数（${passN}+${failN}≠${total}）`)
    return { ok: reasons.length === 0, reasons, kind: 'total' }
  }

  // 仅结果式
  const sum = resultLines[0]
  if (!allowResultForm) reasons.push(`「结果：」协议未登记（${rel}）`)
  if (!/结果：PASS$/.test(sum.trim())) reasons.push('结果式协议须整行以「结果：PASS」结尾')
  return { ok: reasons.length === 0, reasons, kind: 'result' }
}

/** P2：G5 汇总判定 */
export function checkG5Summary({ code, out }) {
  const reasons = []
  if (code !== 0) reasons.push(`exit=${code}`)
  const sums = out.split('\n').filter((l) => /合计\s*\d+/.test(l))
  if (sums.length === 0) { reasons.push('无汇总行'); return { ok: false, reasons } }
  if (sums.length > 1) { reasons.push(`汇总行 ${sums.length} 条（须唯一）`); return { ok: false, reasons } }
  const sum = sums[0]
  for (const [k, re] of [['合计', /合计\s*\d+/g], ['绿', /绿\s*\d+/g], ['红', /红\s*\d+/g]]) {
    const c = countOf(sum, re)
    if (c === 0) reasons.push(`${k} 缺失`)
    else if (c > 1) reasons.push(`${k} 重复 ${c} 次`)
  }
  if (reasons.length) return { ok: false, reasons }
  const total = numOf(sum, /合计\s*(\d+)/)
  const green = numOf(sum, /绿\s*(\d+)/)
  const red = numOf(sum, /红\s*(\d+)/)
  if (!new RegExp(`^合计 ${total}：绿 ${green} / 红 ${red}$`).test(sum.trim())) reasons.push(`汇总行格式不严格: ${sum.trim()}`)
  if (red !== 0) reasons.push(`红项 ${red}`)
  if (total <= 0) reasons.push(`总数 ${total}（须 >0）`)
  if (green + red !== total) reasons.push(`绿+红≠总数（${green}+${red}≠${total}）`)
  return { ok: reasons.length === 0, reasons }
}

/** P3：产物判定 */
export function checkPack({ genCode, exists, text, requiredSections = [], badTokens = ['[object Object]', 'NaN', 'undefined'] }) {
  const reasons = []
  if (genCode !== 0) reasons.push(`生成器退出码 ${genCode}（须 0）`)
  if (!exists) reasons.push('产物不存在')
  if (exists && text.trim() === '') reasons.push('产物为空')
  const missing = requiredSections.filter((s) => !text.includes(s))
  if (missing.length) reasons.push('缺必需结构: ' + missing.join(' | '))
  const bad = badTokens.filter((k) => text.includes(k))
  if (bad.length) reasons.push('异常串: ' + bad.join(', '))
  return { ok: reasons.length === 0, reasons }
}

/** P5：字段唯一 + 枚举 */
export function checkPackFields({ text, fields }) {
  const reasons = []
  for (const f of fields) {
    const all = [...text.matchAll(f.re)].map((m) => m[1].trim())
    if (!all.length) { reasons.push(`${f.key} 缺失`); continue }
    if (all.length > 1) { reasons.push(`${f.key} 重复 ${all.length} 次`); continue }
    if (!f.allow.includes(all[0])) reasons.push(`${f.key}=${all[0]} 非合法枚举`)
  }
  return { ok: reasons.length === 0, reasons }
}

const numOf = (s, re) => { const m = re.exec(s); return m ? Number(m[1]) : null }
const countOf = (s, re) => (s.match(new RegExp(re.source, 'g')) ?? []).length
