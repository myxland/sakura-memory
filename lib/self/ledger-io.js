/**
 * 账本序列化：把记录数组写成「一行一条 JSON」的稳定文本。
 *
 * 设计依据：v4.0 §5.10（账本是追加式 JSONL；合并取原始记录并集）。
 *
 * 约束：字段顺序固定（便于人读与 diff），但不参与哈希计算（哈希只覆盖 LEDGER_FIELDS）。
 */

import { LEDGER_FIELDS } from './ledger.js'

const ORDER = [...LEDGER_FIELDS, 'hash']

export function serializeLedger(entries = []) {
  const lines = []
  for (const e of entries) {
    const out = {}
    for (const k of ORDER) if (e[k] !== undefined) out[k] = e[k]
    // 保底：未登记字段也保留（避免丢数据）
    for (const k of Object.keys(e)) if (!(k in out)) out[k] = e[k]
    lines.push(JSON.stringify(out))
  }
  return lines.length ? `${lines.join('\n')}\n` : ''
}
