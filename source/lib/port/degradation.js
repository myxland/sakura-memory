/**
 * 附录 H.4：降级矩阵。
 *
 * 设计依据：v4.0 附录 H.4 ——
 * 缺派生索引：仍可用「全量对话、写入、召回（降级为关键词或空）」；不可用「向量排序质量」
 * 缺 L-Sem 主库：仍可用「对话、人格、L-Self 读写」；不可用「事实召回与写入」
 * 缺事件真源：仍可用「只读对话」；不可用「成长、判断、撤回审计」
 * 缺表现层：仍可用「全部核心能力」；不可用「声音/动画」
 *
 * 约束：能力是**实测**出来的（探测文件/表/索引），不是配置里写死的。
 */

import { DatabaseSync } from 'node:sqlite'
import { statSafe } from '../util/atomic.js'
import { layout } from '../sys/paths.js'

/**
 * 探测当前数据目录的能力面。
 * @param {{dataDir:string}} args
 */
export function probeCapabilities(args) {
  const L = layout(args.dataDir)
  const hasEvents = Boolean(statSafe(L.events))
  const hasDb = Boolean(statSafe(L.db))
  const hasLedger = Boolean(statSafe(L.ledger))
  const hasKeystore = false // 由调用方补充（密钥库在数据目录之外）

  let hasMemoriesTable = false
  let hasFts = false
  let hasVectors = false
  let dbReadable = false
  let hasDeletions = false
  if (hasDb) {
    let db
    try {
      db = new DatabaseSync(L.db, { readOnly: true })
      dbReadable = true
      try {
        db.prepare('SELECT COUNT(*) FROM memories').get()
        hasMemoriesTable = true
      } catch {
        /* 缺 L-Sem 主表 */
      }
      try {
        db.prepare('SELECT COUNT(*) FROM memory_fts').get()
        hasFts = true
      } catch {
        /* 缺派生索引 */
      }
      try {
        const row = db.prepare('SELECT COUNT(*) AS c FROM memory_vectors').get()
        hasVectors = Number(row?.c ?? 0) > 0
      } catch {
        hasVectors = false
      }
      if (hasMemoriesTable) {
        try {
          hasDeletions = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle='deleted'").get()?.c ?? 0) > 0
        } catch {
          hasDeletions = false
        }
      }
    } catch {
      dbReadable = false
    } finally {
      try {
        db?.close()
      } catch {
        /* ignore */
      }
    }
  }

  // §16.5-11：只有「存在删除且账本缺失」时召回才必须阻断；从未删除过时无需账本
  const recallAllowedWithoutLedger = !hasDeletions
  const capabilities = {
    // 对话本身（宿主侧）不依赖数据目录
    conversation: true,
    // 写入：需要事件真源可追加
    write: hasEvents && dbReadable,
    // 召回：需要事件+账本（阻断条件），L-Sem 缺失时降级为空/关键词
    recall: hasEvents && dbReadable && (hasLedger || recallAllowedWithoutLedger),
    recallKeyword: hasEvents && hasFts && hasMemoriesTable && (hasLedger || recallAllowedWithoutLedger),
    recallSemantic: hasVectors,
    // 事实（L-Sem）
    facts: hasMemoriesTable,
    factsWrite: hasMemoriesTable && hasEvents,
    // 人格与 L-Self
    persona: dbReadable,
    selfRead: hasEvents,
    selfWrite: hasEvents,
    // 成长/判断/撤回审计都需要事件真源
    growth: hasEvents,
    judgment: hasEvents,
    revokeAudit: hasEvents && hasLedger,
    // 表现层（声音/动画）本实现不涉及
    presentation: false,
  }

  const missing = []
  if (!hasLedger && hasDeletions) missing.push({ lack: '撤销账本', usable: ['写入'], unusable: ['召回/装配/导出（有删除时必须阻断）'] })
  if (!hasFts) missing.push({ lack: '派生索引', usable: ['全量对话', '写入', '召回（降级为关键词或空）'], unusable: ['向量排序质量'] })
  if (!hasMemoriesTable) missing.push({ lack: 'L-Sem 主库', usable: ['对话', '人格', 'L-Self 读写'], unusable: ['事实召回与写入'] })
  if (!hasEvents) missing.push({ lack: '事件真源', usable: ['只读对话'], unusable: ['成长', '判断', '撤回审计'] })
  missing.push({ lack: '表现层', usable: ['全部核心能力'], unusable: ['声音/动画'] })

  return {
    ok: capabilities.recall || capabilities.recallKeyword,
    capabilities,
    present: { events: hasEvents, db: hasDb, dbReadable, ledger: hasLedger, memories: hasMemoriesTable, fts: hasFts, vectors: hasVectors, keystore: hasKeystore },
    degradation: missing,
    note: buildNote(capabilities),
  }
}

function buildNote(c) {
  if (!c.selfRead) return '缺事件真源：只能只读对话，成长/判断/撤回审计不可用'
  if (!c.facts) return '缺 L-Sem 主库：对话与人格可用，事实召回与写入不可用'
  if (!c.recallKeyword) return '缺派生索引：召回降级为关键词或空，向量排序质量不可用'
  if (!c.recallSemantic) return '无向量：排序仅词法+时间+重要性（β=0，见 D-006 相关说明）'
  return '全能力可用'
}

/** 与设计矩阵对照（供验收断言） */
export const DESIGN_MATRIX = Object.freeze({
  '派生索引': { usable: ['全量对话', '写入', '召回（降级为关键词或空）'], unusable: ['向量排序质量'] },
  'L-Sem 主库': { usable: ['对话', '人格', 'L-Self 读写'], unusable: ['事实召回与写入'] },
  '事件真源': { usable: ['只读对话'], unusable: ['成长', '判断', '撤回审计'] },
  '表现层': { usable: ['全部核心能力'], unusable: ['声音/动画'] },
})
