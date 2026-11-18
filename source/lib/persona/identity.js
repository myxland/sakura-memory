/**
 * 身份携带：导出 / 导入 / 交接页（§11）。
 *
 * 设计依据：v4.0 §11.1（身份 = 宪法 + 人格文档 + 可注入特质 + 明确偏好；**不含记忆正文**）、
 * §11.3（交接页：一页能读完，讲清她是谁、记得什么、怎么用）、
 * §11.4（两类导入：历史记忆 / 身份携带；导入候选一律 `can_assemble = false`，
 * 三个权限维度正交：来源 / 批准 / 装配）、E10（改名不删旧）。
 *
 * 约束：
 * - 导出**不含**记忆正文、密钥、token；只含身份层与统计。
 * - 导入不删除任何既有数据（rename-never-delete）。
 * - 导入的特质默认不进装配，必须由用户逐维开启（装配权限为第三维，不得由导入自带）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { writeJsonAtomic, statSafe } from '../util/atomic.js'
import { canonicalHash } from '../util/hash.js'
import { withTx, getMeta, setMeta } from '../db/db.js'
import { getTraits, TRAIT_DIMS, canInject } from './traits.js'
import { derivePersonaViews } from './claims.js'
import { buildPersonaDoc } from './assemble.js'
import { cachedStage } from '../self/growth.js'
import { layout } from '../sys/paths.js'
import { VERSIONS } from '../constants.js'
import { ulid } from '../util/ids.js'

export const IDENTITY_FORMAT = 'dsh-mind-identity'

/**
 * 导出身份包。
 * @param {{db:import('node:sqlite').DatabaseSync, identity?:object, nowMs?:number}} args
 */
export function exportIdentity(args = {}) {
  const { db } = args
  const now = args.nowMs ?? Date.now()
  const traits = getTraits(db)
  const views = derivePersonaViews(db)
  const stage = cachedStage(db)
  const identity = args.identity ?? {}
  const doc = buildPersonaDoc({ identity, rules: views.rules, scars: views.scars, stances: views.assembleStances, traits })

  const injectable = Object.fromEntries(
    Object.entries(traits)
      .filter(([, t]) => t.injectionEnabled && t.baselineHuman != null)
      .map(([dim, t]) => [dim, { value: t.value, baselineHuman: t.baselineHuman, enabled: true }]),
  )

  const bundle = {
    format: IDENTITY_FORMAT,
    version: 1,
    created_at: new Date(now).toISOString(),
    app_versions: { ...VERSIONS },
    identity: {
      name: identity.name ?? null,
      form: identity.form ?? null,
      taboos: identity.taboos ?? [],
      agreements: identity.agreements ?? [],
      quirks: identity.quirks ?? [],
    },
    constitution: db.prepare('SELECT body, version FROM constitution ORDER BY version DESC LIMIT 1').get() ?? null,
    persona_doc: { text: doc.text, chars: doc.chars, budget: doc.budget, core_ok: doc.ok },
    traits: { injectable, total: Object.keys(traits).length },
    rules: views.rules.map((r) => ({ text: r.text, at: r.at })),
    stances: views.stances.map((s) => ({ label: s.label, mentions: s.mentions, verified: s.verified })),
    scars: views.scars.core.map((s) => ({ text: s.text, at: s.at })),
    growth: { stage: stage.current, completed: stage.completed, evidence: stage.evidence },
    excludes: {
      memories: true,
      payloads: true,
      credentials: true,
      note: '身份包不含记忆正文与密钥；记忆要么留在原处，要么另导历史包',
    },
  }
  bundle.digest = canonicalHash({ ...bundle, digest: undefined })
  return { ok: true, bundle, json: JSON.stringify(bundle, null, 2) }
}

/**
 * 写身份包到磁盘。
 */
export function writeIdentityBundle({ db, identity, destFile, nowMs }) {
  const r = exportIdentity({ db, identity, nowMs })
  const dest = destFile ?? path.join(process.cwd(), `identity-${Date.now()}.json`)
  writeJsonAtomic(dest, r.bundle)
  return { ok: true, file: dest, bytes: statSafe(dest)?.size ?? 0, digest: r.bundle.digest }
}

/**
 * 导入身份包（不改既有数据；导入项默认不参与装配）。
 * @param {{db:import('node:sqlite').DatabaseSync, bundle:object, approvedBy?:string,
 *          enableInjection?:boolean, nowMs?:number}} args
 * @returns {{ok:boolean, report:object, error?:string}}
 */
export function importIdentity(args = {}) {
  const { db, bundle } = args
  const now = args.nowMs ?? Date.now()
  const at = new Date(now).toISOString()
  if (!bundle || bundle.format !== IDENTITY_FORMAT) return { ok: false, error: '不是身份包', report: null }
  // 摘要校验（不通过则不导入）
  const expect = canonicalHash({ ...bundle, digest: undefined })
  if (bundle.digest && bundle.digest !== expect) {
    return { ok: false, error: '身份包摘要不符（可能被改动）', report: null }
  }

  const report = { imported: [], skipped: [], renamed: [], injection_enabled: 0 }

  withTx(db, () => {
    // 宪法：只追加新版本，不覆盖（E10）
    const cons = bundle.constitution
    if (cons?.body) {
      const cur = db.prepare('SELECT body, version FROM constitution ORDER BY version DESC LIMIT 1').get()
      if (!cur) {
        db.prepare('INSERT INTO constitution(id, version, body, locked, created_at) VALUES(?,?,?,?,?)').run(ulid(now), 1, cons.body, 1, at)
        report.imported.push('constitution')
      } else if (cur.body !== cons.body) {
        db.prepare('INSERT INTO constitution(id, version, body, locked, created_at) VALUES(?,?,?,?,?)').run(ulid(now), Number(cur.version) + 1, cons.body, 1, at)
        report.imported.push('constitution:v+' + (Number(cur.version) + 1))
      } else {
        report.skipped.push('constitution:same')
      }
    }

    // 特质：只写「基线 + 值」，装配开关一律关闭（三维正交，§11.4）
    for (const [dim, t] of Object.entries(bundle.traits?.injectable ?? {})) {
      if (!TRAIT_DIMS.includes(dim)) {
        report.skipped.push(`trait:${dim}:unknown`)
        continue
      }
      const existing = db.prepare('SELECT dim FROM traits WHERE dim = ?').get(dim)
      if (existing) {
        db.prepare('UPDATE traits SET baseline_human = COALESCE(?, baseline_human) WHERE dim = ?').run(t.baselineHuman ?? null, dim)
        report.renamed.push(`trait:${dim}:kept-local-value`)
        continue
      }
      db.prepare(
        `INSERT INTO traits(dim, value, enabled, injection_enabled, evolution_enabled, baseline_human, baseline_model, arc_lo, arc_hi, updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
      ).run(dim, Number(t.value ?? 50), 1, 0, 1, t.baselineHuman ?? null, null, Number(t.value ?? 50) - 5, Number(t.value ?? 50) + 5, at)
      report.imported.push(`trait:${dim}`)
    }

    // 规矩与疤：作为「候选自述」入库，不直接进装配
    for (const r of bundle.rules ?? []) {
      db.prepare(
        "INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)",
      ).run(ulid(now), String(r.text).slice(0, 200), 'rule', JSON.stringify([]), 0, 'imported_candidate', at)
      report.imported.push('rule')
    }
    for (const s of bundle.scars ?? []) {
      db.prepare(
        "INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)",
      ).run(ulid(now), String(s.text).slice(0, 200), 'scar', JSON.stringify([]), 0, 'imported_candidate', at)
      report.imported.push('scar')
    }

    setMeta(db, 'identity_imported_at', at)
    setMeta(db, 'identity_import_approved_by', args.approvedBy ?? 'user')
  })

  // 人格文档：落盘保存（已有则另存新文件，绝不覆盖 —— rename-never-delete）
  if (args.dataDir && bundle.persona_doc?.text) {
    const target = layout(args.dataDir).persona
    try {
      if (statSafe(target)) {
        const alt = target.replace(/\.md$/, `-imported-${now}.md`)
        fs.writeFileSync(alt, bundle.persona_doc.text, { mode: 0o600 })
        report.renamed.push(`persona:${path.basename(alt)}`)
      } else {
        fs.writeFileSync(target, bundle.persona_doc.text, { mode: 0o600 })
        report.imported.push('persona.md')
      }
    } catch (error) {
      report.skipped.push(`persona:${error.message}`)
    }
  }

  // 需要用户逐维开启注入（不得由导入自带）
  if (args.enableInjection) {
    for (const dim of Object.keys(bundle.traits?.injectable ?? {})) {
      const t = getTraits(db)[dim]
      if (t && canInject(getTraits(db), dim).ok) report.injection_enabled += 1
    }
  } else {
    report.note = '导入的特质默认不参与装配，需用户逐维开启（§11.4 三维正交）'
  }

  return { ok: true, report }
}

/** 读身份包文件 */
export function readIdentityBundle(file) {
  if (!statSafe(file)) return { ok: false, error: '文件不存在' }
  try {
    return { ok: true, bundle: JSON.parse(fs.readFileSync(file, 'utf8')) }
  } catch (error) {
    return { ok: false, error: `解析失败：${error.message}` }
  }
}

/**
 * 交接页：一页读完（§11.3）。
 * @param {{db, identity?:object, counts?:object}} args
 */
export function handoverPage(args = {}) {
  const { db } = args
  const traits = getTraits(db)
  const views = derivePersonaViews(db)
  const stage = cachedStage(db)
  const identity = args.identity ?? {}
  const injectable = Object.keys(traits).filter((d) => canInject(traits, d).ok)
  const lines = [
    `# ${identity.name ? `她叫${identity.name}` : '她还没有名字'}`,
    '',
    '## 她是谁',
    identity.form ? `- 你称呼她：${identity.form}` : '',
    injectable.length ? `- 可注入特质：${injectable.join('、')}` : '- 目前没有开启任何可注入特质',
    identity.taboos?.length ? `- 别提：${identity.taboos.join('、')}` : '',
    identity.agreements?.length ? `- 约定：${identity.agreements.join('；')}` : '',
    '',
    '## 她记得什么',
    `- 阶段：${stage.current}（已完成 ${stage.completed}）`,
    `- 立场：${views.stances.length} 条`,
    `- 规矩：${views.rules.length} 条`,
    `- 疤：${views.scars.total} 条（核心摘要 ${views.scars.core.length} 条）`,
    args.counts?.memories != null ? `- 记忆：${args.counts.memories} 条` : '',
    '',
    '## 怎么用',
    '- 启动后自检：`node lib/cli.js status`',
    '- 备份：`node lib/cli.js backup`；恢复：`node lib/cli.js restore <包目录>`',
    '- 迁移：`node lib/cli.js migrate <新目录>`',
    '- 主动性默认关闭；她会在你说话时问一句「我可以自己找你说话吗？」',
    '',
    '## 边界',
    '- 她不能改自己的设定、数值与记忆；所有改动都要你确认',
    '- 删除是终态：删了的正文不可恢复（系统级承诺）；若有旧备份，密码学级承诺需要 KEK 已销毁',
  ]
  return { ok: true, text: lines.filter((l) => l !== null).join('\n') }
}
