#!/usr/bin/env node
/**
 * 命令行：给人用的运维入口（不进模型上下文）。
 *
 * 设计依据：v4.0 §10.3（迁移由 CLI 引导）、§9.4（自检）、§10.2（恢复）、
 * §11.3（交接页）、§13.2（输出结构化）。
 *
 * 约束：所有命令都能在「只有 Node 与数据目录」的情况下运行；不需要拉起宿主。
 */

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createMind } from './api.js'
import { runSelfCheck, selfCheckLine } from './port/selfcheck.js'
import { diagnose, formatHuman, exportDiagnosticsBundle } from './port/diagnostics.js'
import { createBackup, listBackups, verifyBackup } from './port/backup.js'
import { restore } from './port/restore.js'
import { migrateDataDir, preflightMigration, verifyPointer } from './port/migrate.js'
import { exportIdentity, writeIdentityBundle, importIdentity, readIdentityBundle, handoverPage } from './persona/identity.js'
import { keysStatus } from './crypto/keys.js'
import { layout, resolveHome } from './sys/paths.js'
import { METHODS } from './api.js'

const HELP = `dsh-mind CLI

用法: node lib/cli.js <命令> [选项]

  status                      自检摘要（默认）
  selfcheck                   完整自检（JSON）
  diagnose [--diagnose]       人话诊断（结果 + 下一步）
  report                      关于她的简报
  handover                    交接页
  backup [--dest DIR] [--tier L0|L1|L2] [--anchor FILE] [--keep N]
  backups                     列出本地备份
  verify-backup <DIR>         校验一个备份包
  restore <DIR> --to <TARGET> [--allow-degrade] [--dry-run]
  migrate <TARGET> [--from DIR]
  pointer                     查看数据目录指针
  identity-export [--out FILE]
  identity-import <FILE> [--approve NAME]
  remember <文本> [--gist G] [--sensitivity S]
  recall <查询> [--k N]
  methods                     列出 14 个内部方法

公共选项: --dir <数据目录>  --keys <密钥库目录>  --tz <时区>  --json
`

function parseArgs(argv) {
  const out = { _: [], flags: {} }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (next && !next.startsWith('--')) {
        out.flags[key] = next
        i += 1
      } else {
        out.flags[key] = true
      }
    } else {
      out._.push(a)
    }
  }
  return out
}

function openMind(flags, { readOnly = false } = {}) {
  return createMind({
    dataDir: flags.dir,
    keystore: flags.keys,
    tz: flags.tz,
    readOnly,
    initKeys: !readOnly,
  })
}

function out(flags, human, json) {
  if (flags.json) console.log(JSON.stringify(json, null, 2))
  else console.log(human)
}

async function main() {
  const argv = process.argv.slice(2)
  const { _, flags } = parseArgs(argv)
  const cmd = _[0] ?? 'status'

  switch (cmd) {
    case 'help':
    case '--help':
      console.log(HELP)
      return 0

    case 'methods':
      console.log(METHODS.join('\n'))
      return 0

    case 'pointer': {
      const p = verifyPointer(process.env, { expectDir: flags.dir })
      out(flags, `${p.ok ? '正常' : '异常'}：${p.source} — ${p.detail}`, p)
      return p.ok ? 0 : 1
    }

    case 'status': {
      const mind = openMind(flags, { readOnly: true })
      const h = mind.health.check({ tier: flags.tier ?? 'L0', diagnose: true })
      out(flags, [h.data.line, h.data.human].filter(Boolean).join('\n'), h.data)
      mind.close()
      return h.data.selfCheck.ok ? 0 : 1
    }

    case 'selfcheck': {
      const mind = openMind(flags, { readOnly: true })
      const sc = runSelfCheck({ dataDir: mind.dataDir, keystore: mind.keystore, tier: flags.tier ?? 'L0' })
      out(flags, selfCheckLine(sc), sc)
      mind.close()
      return sc.ok ? 0 : 1
    }

    case 'diagnose': {
      const resolved = resolveHome({ env: { ...process.env, ...(flags.dir ? { DSH_MIND_HOME: flags.dir } : {}) } })
      const d = diagnose({ dataDir: resolved.dir, keystore: flags.keys, tier: flags.tier ?? 'L0' })
      out(flags, formatHuman(d), d)
      if (flags.bundle) {
        const b = exportDiagnosticsBundle({ dataDir: resolved.dir, keystore: flags.keys, tier: flags.tier ?? 'L0' })
        console.log(`诊断包：${b.file}`)
      }
      return d.overall === 'blocked' ? 1 : 0
    }

    case 'report': {
      const mind = openMind(flags, { readOnly: true })
      const r = mind.self.report({})
      const d = r.data
      out(
        flags,
        [
          `阶段：${d.stage.current}（已完成 ${d.stage.completed}）`,
          `证据：信任 ${d.evidence.trust} / 自主 ${d.evidence.autonomy} / 主动 ${d.evidence.proactive} / 整合 ${d.evidence.integration}`,
          `立场 ${d.stances} 条；规矩 ${d.rules} 条；疤 ${d.scars} 条`,
          `主动性：${d.consent.status}（问过 ${d.consent.asked} 次，违规 ${d.consent.violations}）`,
          `投影：${d.projection.ok ? '一致' : `落后 ${d.projection.lag}`}`,
        ].join('\n'),
        d,
      )
      mind.close()
      return 0
    }

    case 'handover': {
      const mind = openMind(flags, { readOnly: true })
      const r = mind.self.report({})
      const page = handoverPage({ db: mind.db, counts: r.data.counts })
      out(flags, page.text, page)
      mind.close()
      return 0
    }

    case 'backup': {
      const resolved = resolveHome({ env: { ...process.env, ...(flags.dir ? { DSH_MIND_HOME: flags.dir } : {}) } })
      const b = createBackup({
        dataDir: resolved.dir,
        destRoot: flags.dest,
        freshnessTier: flags.tier ?? 'L1',
        anchorPath: flags.anchor,
        historyKeep: flags.keep ? Number(flags.keep) : 2,
        label: flags.label,
      })
      out(
        flags,
        b.ok ? `备份完成：${b.dir}\n文件 ${b.manifest.files.length} 个，切点 events=${b.manifest.cut.events_last_sequence} sem=${b.manifest.cut.sem_commit_seq}` : `备份失败：${b.error}`,
        b,
      )
      return b.ok ? 0 : 1
    }

    case 'backups': {
      const resolved = resolveHome({ env: { ...process.env, ...(flags.dir ? { DSH_MIND_HOME: flags.dir } : {}) } })
      const list = listBackups(layout(resolved.dir).backups)
      out(flags, list.length ? list.map((b) => `${b.name}  ${b.created ?? ''}  ${(b.bytes / 1024).toFixed(0)}KB`).join('\n') : '（没有备份）', list)
      return 0
    }

    case 'verify-backup': {
      const dir = _[1]
      if (!dir) {
        console.error('缺少备份目录')
        return 2
      }
      const v = verifyBackup(dir)
      out(flags, v.ok ? `备份有效：${v.present.length} 个文件` : `备份有问题：\n- ${v.errors.join('\n- ')}`, v)
      return v.ok ? 0 : 1
    }

    case 'restore': {
      const dir = _[1]
      const to = flags.to
      if (!dir || !to) {
        console.error('用法：restore <备份目录> --to <目标目录>')
        return 2
      }
      const r = restore({
        backupDir: dir,
        targetDir: to,
        keystore: flags.keys,
        tier: flags.tier ?? 'L1',
        anchorPath: flags.anchor,
        allowDegrade: Boolean(flags['allow-degrade']),
        dryRun: Boolean(flags['dry-run']),
      })
      const lines = [
        `${r.ok ? '恢复成功' : '恢复被阻断'}（${r.status}${r.overall ? '/' + r.overall : ''}）`,
        ...r.steps.map((s) => `  ${s.ok ? '✓' : '✗'} ${s.step}. ${s.name} — ${s.detail}`),
      ]
      if (r.anchor_unverified) lines.push('  ⚠ 锚点未验证（anchor_unverified）：旧包可能复活已删内容')
      if (r.quarantined?.length) lines.push(`  隔离 ${r.quarantined.length} 条载荷（整体不得判 pass）`)
      if (r.warnings?.length) lines.push(...r.warnings.map((w) => `  ! ${w}`))
      out(flags, lines.join('\n'), r)
      return r.ok ? 0 : 1
    }

    case 'migrate': {
      const to = _[1]
      if (!to) {
        console.error('用法：migrate <目标目录> [--from <源目录>]')
        return 2
      }
      const from = flags.from ?? resolveHome().dir
      const pre = preflightMigration({ from, to })
      if (!pre.ok) {
        out(flags, `预检未通过：\n- ${pre.checks.filter((c) => !c.ok).map((c) => `${c.name}：${c.detail}`).join('\n- ')}`, pre)
        return 1
      }
      const r = migrateDataDir({ from, to, writeLocator: true })
      out(flags, r.ok ? `迁移完成：${r.from} → ${r.to}\n已复制 ${r.copied} 个文件并逐个校验；指针已写入 ${r.locator}` : `迁移失败：${r.error}`, r)
      return r.ok ? 0 : 1
    }

    case 'identity-export': {
      const mind = openMind(flags, { readOnly: true })
      if (flags.out) {
        const w = writeIdentityBundle({ db: mind.db, destFile: flags.out })
        out(flags, `身份包：${w.file}（${w.bytes} 字节）`, w)
      } else {
        const e = exportIdentity({ db: mind.db })
        out(flags, e.json, e.bundle)
      }
      mind.close()
      return 0
    }

    case 'identity-import': {
      const file = _[1]
      if (!file) {
        console.error('用法：identity-import <身份包.json>')
        return 2
      }
      const read = readIdentityBundle(file)
      if (!read.ok) {
        console.error(read.error)
        return 1
      }
      const mind = openMind(flags)
      const r = importIdentity({ db: mind.db, bundle: read.bundle, approvedBy: flags.approve ?? 'user' })
      out(flags, r.ok ? `导入完成：${r.report.imported.length} 项，跳过 ${r.report.skipped.length} 项\n${r.report.note ?? ''}` : `导入失败：${r.error}`, r)
      mind.close()
      return r.ok ? 0 : 1
    }

    case 'remember': {
      const text = _.slice(1).join(' ')
      if (!text) {
        console.error('用法：remember <文本>')
        return 2
      }
      const mind = openMind(flags)
      const r = mind.memory.remember({ text, gist: flags.gist, sensitivity: flags.sensitivity ?? 'personal', importance: flags.importance ? Number(flags.importance) : 0.6 })
      const msg = !r.ok
        ? `未记住：${r.error?.message}`
        : r.data.quarantined
          ? `未入库，已隔离待审：${r.data.reason}（可用 memory.query 查看隔离区）`
          : `已记住：${r.data.id}`
      out(flags, msg, r)
      mind.close()
      return r.ok ? 0 : 1
    }

    case 'recall': {
      const query = _.slice(1).join(' ')
      const mind = openMind(flags, { readOnly: true })
      const r = mind.memory.recall({ query, k: flags.k ? Number(flags.k) : 5 })
      out(flags, r.data?.injected || '（没想起来什么）', r.data)
      mind.close()
      return 0
    }

    case 'keys': {
      const st = keysStatus({ ksDir: flags.keys })
      out(flags, `密钥库：${st.ksDir}\nKEK：${st.kek ? '有' : '无'}\n摘要密钥：${st.digest ? '有' : '无'}`, st)
      return st.kek && st.digest ? 0 : 1
    }

    default:
      console.error(`未知命令：${cmd}\n\n${HELP}`)
      return 2
  }
}

main()
  .then((code) => process.exit(code ?? 0))
  .catch((error) => {
    console.error(`错误：${error.message}`)
    if (process.env.DSH_MIND_DEBUG) console.error(error.stack)
    process.exit(1)
  })
