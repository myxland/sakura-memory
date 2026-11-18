#!/usr/bin/env node
/**
 * 错误码规约检查（§9.3 / 附录 B / D-001）。
 *
 * 检查：
 *   1. 每个公共码都有 text / next / http / retryable；
 *   2. 每个公共码都有风格，且属于四种风格之一（D-001 补的第四类：业务拒绝）；
 *   3. 每个内部原因码都映射到已登记公共码；
 *   4. MindError.toJSON 带 style，describeError 与 styleOf 一致。
 *
 * 用法：node scripts/check-errors.mjs
 * 退出码：0 全过；1 有缺口。
 */

import {
  PUBLIC_CODES,
  PUBLIC_CODE_LIST,
  REASON_CODES,
  STYLE,
  STYLE_OF_CODE,
  STYLE_TEXT,
  MindError,
  styleOf,
  describeError,
} from '../lib/errors.js'

const rows = []
const add = (id, name, ok, detail) => rows.push({ id, name, ok: Boolean(ok), detail })

const STYLES = new Set(Object.values(STYLE))
const missingMeta = PUBLIC_CODE_LIST.filter((c) => {
  const m = PUBLIC_CODES[c]
  return !m || !m.text || !m.next || !Number.isInteger(m.http) || typeof m.retryable !== 'boolean'
})
add('E-1', `${PUBLIC_CODE_LIST.length} 个公共码都有结果 + 下一步 + HTTP`, missingMeta.length === 0, missingMeta.join(', ') || '齐')

const noStyle = PUBLIC_CODE_LIST.filter((c) => !STYLE_OF_CODE[c] || !STYLES.has(STYLE_OF_CODE[c]))
add('E-2', '每个公共码都有四种风格之一', noStyle.length === 0, noStyle.length ? `缺：${noStyle.join(', ')}` : Object.values(STYLE_OF_CODE).reduce((acc, s) => ({ ...acc, [s]: (acc[s] ?? 0) + 1 }), {}))

const badReason = Object.entries(REASON_CODES).filter(([, code]) => !PUBLIC_CODES[code])
add('E-3', `${Object.keys(REASON_CODES).length} 个原因码都映射到已登记公共码`, badReason.length === 0, badReason.map(([r, c]) => `${r}→${c}`).join(', ') || '齐')

const err = new MindError('POLICY_DENIED', null)
const desc = describeError('MODEL_UNAVAILABLE')
add('E-4', '错误对象与界面描述都带 style', err.toJSON().error.style === err.style && desc.style === styleOf('MODEL_UNAVAILABLE'), `POLICY_DENIED=${err.style}；MODEL_UNAVAILABLE=${desc.style}`)

add('E-5', '四种风格都有界面用语（不直接显示 code）', Object.values(STYLE).every((s) => Boolean(STYLE_TEXT[s])), Object.keys(STYLE_TEXT).join(', '))

const failed = rows.filter((r) => !r.ok)
console.log('# 错误码规约检查（§9.3 / 附录 B）')
console.log('')
for (const r of rows) console.log(`- ${r.ok ? '✅' : '❌'} ${r.id} ${r.name}：${typeof r.detail === 'object' ? JSON.stringify(r.detail) : r.detail}`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
