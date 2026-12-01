/**
 * 诊断：把自检结果翻译成「结果 + 下一步」，并落一份可分发的诊断包。
 *
 * 设计依据：v4.0 §9.3（三种风格：装不上 / 后端挂了 / 数据坏了；界面只出现「结果 + 下一步」）、
 * §9.2（用户可读的落选理由）、附录 B（13 个公共码的用户文案）、
 * §12.6（诊断包不得含凭据与正文）。
 *
 * 约束：
 * - 诊断包只含计数、哈希、检查项、版本；不含任何正文、密钥、token。
 * - 风格只用于「环境/数据」类问题；业务拒绝不套风格（DEVIATIONS D-001）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { layout } from '../sys/paths.js'
import { writeJsonAtomic, statSafe, dirUsage } from '../util/atomic.js'
import { runSelfCheck } from './selfcheck.js'
import { listBackups } from './backup.js'
import { ledgerStatus } from '../self/ledger.js'
import { readEvents } from '../self/eventlog.js'
import { VERSIONS } from '../constants.js'

const STYLE = Object.freeze({ NOT_INSTALLED: 'notInstalled', BACKEND_DOWN: 'backendDown', DATA_CORRUPT: 'dataCorrupt' })

/** 检查项 → 风格（只在环境/数据类问题上用三种风格） */
export function styleForCheck(name = '') {
  if (/密钥|KEK|摘要密钥|加密数据/.test(name)) return STYLE.NOT_INSTALLED
  if (/新鲜度|锚点|数据库可打开/.test(name)) return STYLE.BACKEND_DOWN
  if (/事件流|账本|投影|schema|指针/.test(name)) return STYLE.DATA_CORRUPT
  return null
}

/**
 * 生成诊断。
 * @param {{dataDir:string, keystore?:string, tier?:string, anchorPath?:string, nowMs?:number}} opts
 */
export function diagnose(opts) {
  const dataDir = path.resolve(opts.dataDir)
  const L = layout(dataDir)
  const nowMs = opts.nowMs ?? Date.now()
  const check = runSelfCheck({ dataDir, keystore: opts.keystore, tier: opts.tier, anchorPath: opts.anchorPath, nowMs })

  const failing = check.checks.filter((c) => !c.ok)
  const withStyle = failing.map((c) => ({ ...c, style: styleForCheck(c.name) }))
  const primaryStyle = withStyle.find((c) => c.style)?.style ?? null

  // 额外环境事实（不含正文）
  const facts = [{ k: '数据目录', v: dataDir }, { k: '占用', v: `${(dirUsage(dataDir).bytes / 1048576).toFixed(1)}MB` }]
  facts.push({ k: '版本', v: `schema=${VERSIONS.DB_SCHEMA_VERSION} persona=${VERSIONS.PERSONA_SCHEMA_VERSION} assembly=${VERSIONS.ASSEMBLY_FORMAT_VERSION}` })
  let counts = { memories: null, events: null, ledgerEntries: null }
  if (statSafe(L.db)) {
    try {
      const db = new DatabaseSync(L.db, { readOnly: true })
      counts.memories = Number(db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
      counts.events = Number(db.prepare('SELECT COUNT(*) AS c FROM events_index').get()?.c ?? 0)
      db.close()
    } catch {
      /* 计数失败不影响诊断输出 */
    }
  }
  if (counts.memories !== null) facts.push({ k: '记忆条数', v: String(counts.memories) })
  if (counts.events !== null) facts.push({ k: '事件条数', v: String(counts.events) })

  const led = ledgerStatus(L.ledger)
  facts.push({ k: '账本', v: `${led.chains} 链 / ${led.entries} 条 / 删除 ${led.deleted}` })
  if (!led.ok) facts.push({ k: '账本异常', v: (led.errors[0] ?? led.chainErrors[0] ?? '').slice(0, 80) })

  const ev = readEvents(L.events, { limit: 1 })
  facts.push({ k: '最新事件', v: ev.events[0]?.created_at ?? '（无）' })

  const backups = listBackups(L.backups)
  facts.push({ k: '本地备份', v: backups.length ? `${backups.length} 份，最新 ${backups[0].created ?? backups[0].name}` : '（无）' })

  const advice = []
  for (const c of withStyle) {
    advice.push({ check: c.name, severity: c.severity, style: c.style, next: c.next ?? '按设计文档 §10 处置' })
  }
  if (advice.length === 0) {
    advice.push({ check: 'all', severity: 'info', style: null, next: '无需处理' })
  }

  return {
    at: new Date(nowMs).toISOString(),
    headline: check.overall === 'pass' ? '一切正常' : check.overall === 'pass_with_warnings' ? `有 ${check.summary.warn} 项需要注意` : '有阻塞问题',
    overall: check.overall,
    style: primaryStyle,
    selfCheck: check,
    facts,
    advice,
    backups: backups.slice(0, 3).map((b) => ({ name: b.name, created: b.created })),
  }
}

/**
 * 人话输出（结果 + 下一步）。界面只显示这一段。
 */
export function formatHuman(diag) {
  const lines = []
  const head = diag.style === STYLE.NOT_INSTALLED
    ? '有东西没装上'
    : diag.style === STYLE.BACKEND_DOWN
      ? '后端暂时不可用'
      : diag.style === STYLE.DATA_CORRUPT
        ? '数据有点问题'
        : diag.headline
  lines.push(`【结果】${head}`)
  if (diag.selfCheck.summary.fail > 0) {
    for (const c of diag.selfCheck.checks.filter((x) => !x.ok).slice(0, 4)) {
      lines.push(`- ${c.name}：${c.detail}`)
    }
  } else {
    lines.push(`- 检查了 ${diag.selfCheck.summary.total} 项，全部通过`)
  }
  const next = diag.advice.find((a) => a.severity === 'fatal') ?? diag.advice.find((a) => a.severity === 'degrade') ?? diag.advice[0]
  lines.push(`【下一步】${next?.next ?? '无需处理'}`)
  return lines.join('\n')
}

/**
 * 导出诊断包（可分发给支持人员；不含正文/密钥）。
 * @param {{dataDir:string, destFile?:string, keystore?:string, tier?:string, anchorPath?:string}} opts
 */
export function exportDiagnosticsBundle(opts) {
  const dataDir = path.resolve(opts.dataDir)
  const diag = diagnose({ dataDir, keystore: opts.keystore, tier: opts.tier, anchorPath: opts.anchorPath })
  const bundle = {
    format: 'dsh-mind-diagnostics',
    version: 1,
    generated_at: diag.at,
    no_secrets: true,
    note: '本包不含正文、密钥、token；只含计数、哈希、检查项与版本',
    diagnose: diag,
    ledgerStatus: ledgerStatus(layout(dataDir).ledger),
  }
  const dest = opts.destFile ?? path.join(dataDir, 'logs', `diagnostics-${Date.now()}.json`)
  writeJsonAtomic(dest, bundle)
  return { ok: true, file: dest, bytes: statSafe(dest)?.size ?? 0, overall: diag.overall }
}
