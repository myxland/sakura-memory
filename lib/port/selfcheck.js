/**
 * 自检：把「数据是否可信」拆成可逐条判定的检查项。
 *
 * 设计依据：v4.0 §9.4（自检项：文件存在、库可打开、索引计数、FTS、账本链、投影水位、
 * 载荷抽样、密钥可用、指针、容量）、§10.7（容量与损坏的处置）、
 * §4.2（故障分级：哪些 deny、哪些降级）、附录 B（失败要能落到 13 个码）。
 *
 * 约束：
 * - 只读：自检不得修改任何数据（不可写时降级为只读检查并标注）。
 * - 每条检查给出 `severity`（fatal / degrade / info）与可执行的下一步。
 * - 不吞异常：异常本身就是一条失败项。
 */

import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { statSafe, dirUsage } from '../util/atomic.js'
import { layout, keystoreDir, assertKeystoreOutsideDataDir } from '../sys/paths.js'
import { scanIntegrity, capacity } from '../self/eventlog.js'
import { readLedger, verifyLedger, reduceLedger, isUsageRevoked } from '../self/ledger.js'
import { health as dbHealth, schemaVersion } from '../db/db.js'
import { keysStatus } from '../crypto/keys.js'
import { verifyPointer } from './migrate.js'
import { resolveSource } from '../freshness/sources.js'
import { readConsent } from '../presence/consent.js'
import { VERSIONS, PORT } from '../constants.js'

/**
 * @param {{
 *   dataDir:string, keystore?:string, tier?:'L0'|'L1'|'L2', anchorPath?:string,
 *   nowMs?:number, samplePayloads?:number
 * }} opts
 * @returns {{
 *   ok:boolean, overall:'pass'|'pass_with_warnings'|'blocked',
 *   checks:Array<{name:string, ok:boolean, severity:string, detail:string, next?:string}>,
 *   summary:{total:number, pass:number, fail:number, warn:number}
 * }}
 */
export function runSelfCheck(opts) {
  const dataDir = path.resolve(opts.dataDir)
  const L = layout(dataDir)
  const checks = []
  const add = (name, ok, severity, detail, next) => checks.push({ name, ok, severity, detail, next })
  const warn = (name, ok, detail, next) => add(name, ok, 'degrade', detail, next)
  const fatal = (name, ok, detail, next) => add(name, ok, 'fatal', detail, next)
  const info = (name, ok, detail) => add(name, ok, 'info', detail)

  // 1 目录与布局
  const dirOk = Boolean(statSafe(L.root))
  fatal('数据目录存在', dirOk, dirOk ? dataDir : `不存在：${dataDir}`, '先初始化或修正指针')
  if (!dirOk) return finish(checks)

  // 2 事件流
  const ev = scanIntegrity(L.events)
  fatal(
    '事件流可读且完整',
    ev.ok,
    ev.ok
      ? `${ev.count} 条，最后 seq=${ev.lastSequence}`
      : `缺口 ${JSON.stringify(ev.gaps)} 乱序 ${ev.outOfOrder.length} 坏行 ${ev.badLines.length} 截断尾行=${Boolean(ev.truncatedTail)}`,
    '按 §10.7 处置：坏行另存、缺口用备份补齐；不要就地改写',
  )
  const cap = capacity(L.events, { softCapBytes: PORT.eventsSoftCapBytes, warnRatio: PORT.warnRatio })
  warn('事件流容量', cap.level !== 'full', `${(cap.bytes / 1048576).toFixed(1)}MB（${cap.level}）`, '接近上限时先备份再归档')

  // 3 账本
  const led = readLedger(L.ledger)
  const ledVerify = verifyLedger(led.entries)
  fatal(
    '撤销账本可校验',
    ledVerify.ok,
    ledVerify.ok ? `${ledVerify.chains.length} 链，${led.entries.length} 条` : ledVerify.errors.concat(...ledVerify.chains.map((c) => c.errors)).slice(0, 3).join('; '),
    '账本损坏时召回与恢复都会被阻断（§16.5-11）',
  )
  const reduced = reduceLedger(led.entries)
  info('账本墓碑数', true, `${[...reduced.values()].filter((r) => r.deleted).length} 条删除`)

  // 4 数据库
  let db = null
  if (statSafe(L.db)) {
    try {
      db = new DatabaseSync(L.db, { readOnly: true })
      const h = dbHealth(db)
      fatal('数据库可打开', h.ok, JSON.stringify({ wal: h.wal, tables: h.tables, fts: h.fts }), '损坏时从备份恢复（§10.5）')
      fatal('schema 版本一致', schemaVersion(db) === VERSIONS.DB_SCHEMA_VERSION, `实际 ${schemaVersion(db)} / 期望 ${VERSIONS.DB_SCHEMA_VERSION}`, '版本不一致时禁止写入')
      const wm = Number(db.prepare("SELECT v FROM meta WHERE k='projection_watermark'").get()?.v ?? 0)
      fatal('投影水位追上真源', wm === ev.lastSequence, `watermark=${wm} target=${ev.lastSequence}`, '运行 projection.catchUp 补齐')
    } catch (error) {
      fatal('数据库可打开', false, error.message, '从备份恢复')
    }
  } else {
    fatal('数据库文件存在', false, `缺少 ${L.db}`, '首次运行应初始化；已有数据时应从备份恢复')
  }

  // 5 密钥
  const ksDir = path.resolve(opts.keystore ?? keystoreDir())
  const ks = keysStatus({ ksDir })
  const outside = assertKeystoreOutsideDataDir(dataDir, ksDir)
  fatal('密钥库在数据目录之外', outside.ok, outside.ok ? ksDir : outside.reason, '把密钥库移出数据目录（否则会随备份泄露）')
  warn('KEK 可用', ks.kek, ks.kek ? '已就绪' : '缺失：加密载荷不可读', '启动时再生成会丢失旧载荷，需导入凭据迁移包')
  warn('摘要密钥可用', ks.digest, ks.digest ? '已就绪' : '缺失：载荷完整性只能标 unverifiable', '导入凭据迁移包')
  if (db) {
    const encrypted = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE sensitivity IN ('personal','sensitive','restricted')").get()?.c ?? 0)
    if (encrypted > 0 && !ks.kek) {
      fatal('加密数据可解', false, `${encrypted} 条加密记忆，但 KEK 缺失`, '导入凭据迁移包后重试')
    }
  }

  // 6 指针（必须对照被检查的目录，不能只看全局默认位置）
  const ptr = verifyPointer(process.env, { expectDir: dataDir })
  warn('数据目录指针', ptr.ok, `${ptr.source}：${ptr.detail}`, '指针错乱会导致读写不同目录')

  // 7 容量
  const usage = dirUsage(dataDir)
  warn('数据目录容量', usage.bytes < PORT.eventsSoftCapBytes * 4, `${(usage.bytes / 1048576).toFixed(1)}MB / ${usage.files} 文件`, '过大时清理 trace 与旧备份')

  // 8 新鲜度档
  const source = resolveSource({ tier: opts.tier ?? 'L1', ledgerPath: L.ledger, anchorPath: opts.anchorPath })
  const tierInfo = source.tier === 'L0'
    ? { usable: true, note: 'L0：只能证明系统级删除' }
    : source.tier === 'L2'
      ? { usable: false, note: 'L2 需要外部协调服务；未配置（D-003，可选）' }
      : { usable: Boolean(opts.anchorPath && statSafe(opts.anchorPath)), note: opts.anchorPath ? '锚点已配置' : '未配置外部锚点' }
  if (source.tier === 'L1' && !opts.anchorPath) {
    info('新鲜度来源', true, 'L1 未配置外部锚点：恢复只能降级为 L0（可选；不影响本地使用）')
  } else {
    warn('新鲜度来源可用', tierInfo.usable, `${source.tier}：${tierInfo.note}`, '配置 L1 外部锚点，否则恢复只能降级为 L0（anchor_unverified）')
  }

  // 8.5 载荷完整性（§16.5-8：删载荷不留墓碑 → dangling，属主数据损坏）
  if (db) {
    try {
      const rows = db.prepare('SELECT id, payload_ref FROM memories WHERE payload_ref IS NOT NULL').all()
      const events = db.prepare('SELECT event_id, payload_ref FROM events_index WHERE payload_ref IS NOT NULL').all()
      const refs = [...new Set([...rows.map((r) => r.payload_ref), ...events.map((e) => e.payload_ref)])]
      const dangling = []
      for (const ref of refs) {
        const files = [path.join(L.payloads, `${ref}.bin`), path.join(L.payloads, `${ref}.enc`)]
        const exists = files.some((f) => statSafe(f))
        if (exists) continue
        const rev = isUsageRevoked(reduced, ref, 'recall')
        const owner = rows.find((r) => r.payload_ref === ref)
        const tombstoned = rev.revoked || (owner && db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(owner.id)?.lifecycle === 'deleted')
        if (!tombstoned) dangling.push(ref)
      }
      fatal(
        '载荷无悬空引用',
        dangling.length === 0,
        dangling.length === 0 ? `${refs.length} 个引用全部可解析` : `${dangling.length} 个载荷缺失且无墓碑（dangling）`,
        'dangling 属主数据损坏：从备份恢复或补齐墓碑（§16.5-8）',
      )
    } catch (error) {
      warn('载荷完整性检查', false, `未能检查：${error.message}`, '检查数据库与载荷目录权限')
    }
  }
  // 9 同意状态（只读）
  if (db) {
    try {
      const c = readConsent(db)
      info('主动性同意', true, `status=${c.status} asked=${c.askedCount} violations=${c.violations}`)
    } catch {
      info('主动性同意', true, '未初始化')
    }
  }

  if (db) {
    try {
      db.close()
    } catch {
      /* ignore */
    }
  }
  return finish(checks)
}

function finish(checks) {
  const pass = checks.filter((c) => c.ok).length
  const fail = checks.filter((c) => !c.ok).length
  const warn = checks.filter((c) => !c.ok && c.severity === 'degrade').length
  const fatals = checks.filter((c) => !c.ok && c.severity === 'fatal').length
  const overall = fatals > 0 ? 'blocked' : warn > 0 ? 'pass_with_warnings' : 'pass'
  return { ok: fatals === 0, overall, checks, summary: { total: checks.length, pass, fail, warn } }
}

/**
 * 把自检结果压成一行结论（给界面用）。
 */
export function selfCheckLine(result) {
  if (result.overall === 'pass') return `自检通过（${result.summary.total} 项）`
  if (result.overall === 'pass_with_warnings') return `自检通过，但有 ${result.summary.warn} 项需要注意`
  const first = result.checks.find((c) => !c.ok && c.severity === 'fatal')
  return `自检未通过：${first?.name ?? '未知'}（${first?.detail ?? ''}）`
}
