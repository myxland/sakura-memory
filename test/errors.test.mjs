/**
 * 错误码一致性测试（**期望值来自文档 §9.3 表格**）
 *
 * 这是旧实现最典型的一个坑：reason_code 有 25 个、0 处构造 = 死代码；
 * 失败信封缺 retryable / reason_code；HTTP 与码错配。
 * 这里三条都做成可失败检查。
 */
import fs from 'node:fs'
import { loadPinnedDoc, PINNED_DOC_VERSION, section } from './_doc.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ERRMOD from '../core/errors.js'
import {
  PUBLIC_CODES, REASON_CODES, reasonsOf, isKnownReason, MindError, toErrorResponse,
} from '../core/errors.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const NEXT = path.resolve(HERE, '..')

const { text: doc, name: docName } = loadPinnedDoc()
console.log(`设计文档：${docName}（钉死 ${PINNED_DOC_VERSION}）`)

let pass = 0, fail = 0
const t = (name, cond, evidence = '') => {
  if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗', name, evidence) }
}

// ── 1. 13 个公共码：从文档表格解析，逐行比对字符串 / HTTP / 可重试 ──
console.log('── §9.3 公共码表')
{
  const i = doc.indexOf('**公共码（13 个')
  const j = doc.indexOf('**内部原因码**', i)
  const rows = doc.slice(i, j).split('\n')
    .filter((l) => /^\|\s*`[A-Z_]+`/.test(l.trim()))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
  t('文档解析到 13 行公共码', rows.length === 13, String(rows.length))
  t('代码常量也是 13 个', Object.keys(PUBLIC_CODES).length === 13, String(Object.keys(PUBLIC_CODES).length))

  for (const [codeCell, httpCell, retryCell] of rows) {
    const code = codeCell.replace(/`/g, '')
    const http = Number(httpCell)
    const spec = PUBLIC_CODES[code]
    if (!spec) { t(`文档码 ${code} 在代码里存在`, false); continue }
    t(`${code} HTTP=${http}`, spec.http === http, `code=${spec.http} doc=${http}`)
    const docNo = /^否$/.test(retryCell)
    t(`${code} 可重试=${retryCell}`, spec.retryable === !docNo, `code=${spec.retryable} doc=${retryCell}`)
  }
  const extra = Object.keys(PUBLIC_CODES).filter((c) => !rows.some(([cell]) => cell.replace(/`/g, '') === c))
  t('代码里没有文档外的公共码', extra.length === 0, extra.join(','))
}

// ── 2. 原因码：每个映射到公共码，无孤立、无重名 ──
console.log('\n── 内部原因码')
{
  const entries = Object.entries(REASON_CODES)
  t('原因码非空', entries.length > 0, String(entries.length))
  const bad = entries.filter(([, pub]) => !Object.hasOwn(PUBLIC_CODES, pub))
  t('每个原因码都映射到 13 个公共码之一（无孤立）', bad.length === 0, JSON.stringify(bad))
  const dup = new Set(); const dups = []
  for (const [r] of entries) { if (dup.has(r)) dups.push(r); dup.add(r) }
  t('原因码无重名', dups.length === 0, dups.join(','))
  t('文档示例 PROVIDER_CONNECTION_REFUSED → MODEL_UNAVAILABLE',
    REASON_CODES.PROVIDER_CONNECTION_REFUSED === 'MODEL_UNAVAILABLE')
  t('reasonsOf 反向可查', reasonsOf('MODEL_UNAVAILABLE').includes('PROVIDER_CONNECTION_REFUSED'))
  t('isKnownReason 认得出来且拒绝未知',
    isKnownReason('PROVIDER_TIMEOUT') === true && isKnownReason('NOT_A_REASON') === false)
}

// ── 3. 「每个原因码必须被真实构造」——反向 grep next/ ──
console.log('\n── 原因码必须被真实使用（禁止死目录）')
{
  const files = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) { if (e.name !== 'test') walk(p) } else if (/\.(js|mjs)$/.test(e.name)) files.push(p)
    }
  }
  walk(NEXT)
  const src = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n')
  const unused = Object.keys(REASON_CODES).filter((r) => {
    const re = new RegExp(`reason:\\s*'${r}'|reason:\\s*"${r}"`)
    return !re.test(src)
  })
  // 允许暂未接线，但必须登记目标批次；最终验收（--final）时台账必须为空
  const { PENDING_REASONS } = ERRMOD
  const untracked = unused.filter((r) => !Object.hasOwn(PENDING_REASONS, r))
  t('未接线的原因码都在台账里（无野生死码）', untracked.length === 0, untracked.join(','))
  const stale = Object.keys(PENDING_REASONS).filter((r) => !Object.hasOwn(REASON_CODES, r))
  t('台账里没有已删除的原因码', stale.length === 0, stale.join(','))
  const batchArg = process.argv.find((a) => a.startsWith('--batch='))
  if (batchArg) {
    const batch = Number(batchArg.slice(8))
    // 到了第 N 批，台账里标注 ≤N 的原因码必须已有真实抛出点
    const due = Object.entries(PENDING_REASONS).filter(([, b]) => b <= batch).map(([r]) => r)
    const notYet = due.filter((r) => !new RegExp(`reason:\\s*'${r}'`).test(src))
    t(`第 ${batch} 批应接线的原因码都已抛出（${due.length} 条）`, notYet.length === 0, notYet.join(','))
  }
  if (process.argv.includes('--final')) {
    t('最终验收：待接线台账必须为空', unused.length === 0, unused.join(','))
  } else {
    console.log(`     （台账待接线 ${unused.length} 条：${unused.map((r) => r + '@批' + PENDING_REASONS[r]).join(', ')}）`)
  }
}

// ── 4. 响应形状与 §9.3 原文一致 ──
console.log('\n── §9.3 响应形状')
{
  // 期望字段集合从文档的 JSON 示例里解析，不用手写清单
  const ex = /\{\s*"code":\s*"MODEL_UNAVAILABLE"[\s\S]*?\}/.exec(doc)
  const docFields = ex ? [...ex[0].matchAll(/"([a-z_]+)":/g)].map((m) => m[1]).sort() : []
  t('文档 JSON 示例可解析出字段集', docFields.length >= 4, docFields.join(','))

  const err = new MindError('MODEL_UNAVAILABLE', '模型服务暂时不可用', {
    reason: 'PROVIDER_CONNECTION_REFUSED', requestId: 'req_x',
  })
  const body = err.toResponse()
  t('含 code', body.code === 'MODEL_UNAVAILABLE')
  t('含 reason_code（下划线命名，不是 reasonCode）', body.reason_code === 'PROVIDER_CONNECTION_REFUSED')
  t('含 message', typeof body.message === 'string' && body.message.length > 0)
  t('含 retryable', body.retryable === true)
  t('含 request_id（下划线命名）', body.request_id === 'req_x')
  t('HTTP 由公共码决定（503）', err.http === 503)
  t('字段集合与文档示例一致（期望值来自文档）',
    JSON.stringify(Object.keys(body).sort()) === JSON.stringify(docFields),
    `code=${Object.keys(body).sort().join(',')} doc=${docFields.join(',')}`)
}

// ── 5. 结构性约束：错配必须抛错，不允许"403 配 VALIDATION_ERROR" ──
console.log('\n── 错配防线')
{
  let threw = false
  try { new MindError('NOPE', 'x') } catch { threw = true }
  t('未登记的公共码直接抛错', threw)

  threw = false
  try { new MindError('MODEL_TIMEOUT', 'x', { reason: 'PROVIDER_CONNECTION_REFUSED' }) } catch { threw = true }
  t('原因码与公共码错配直接抛错', threw)

  const { http, body } = toErrorResponse(new TypeError('boom'), { requestId: 'req_y' })
  t('未知异常不冒充具体码（走 CONTEXT_BUILD_FAILED）', body.code === 'CONTEXT_BUILD_FAILED' && http === 500)
  t('未知异常不外泄原始 message', !/boom/.test(body.message), body.message)
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
