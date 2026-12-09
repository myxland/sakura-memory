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
  const expect = canonicalHash({ ...bundle, digest: undefined })
  if (bundle.digest && bundle.digest !== expect) return { ok: false, error: '身份包摘要不符（可能被改动）', report: null }

  const candidates = []
  const conflicts = []

  // 宪法：与现有不同 → 冲突提示（批准也只能追加新版本，不覆盖）
  const curCons = db.prepare('SELECT body, version FROM constitution ORDER BY version DESC LIMIT 1').get()
  if (bundle.constitution?.body) {
    const body = String(bundle.constitution.body)
    candidates.push({ kind: 'constitution', text: body.slice(0, 160), body, source: 'bundle' })
    if (curCons && curCons.body !== body) {
      conflicts.push({ kind: 'constitution', note: '与现有宪法不同；批准将追加新版本（不覆盖旧版）' })
    }
  }

  for (const r of bundle.rules ?? []) {
    const text = String(r.text ?? '').trim()
    if (!text) continue
    const dup = db.prepare("SELECT id FROM self_claims WHERE kind='rule' AND claim = ?").get(text.slice(0, 200))
    candidates.push({ kind: 'rule', text, source: 'bundle' })
    if (dup) conflicts.push({ kind: 'rule', text, note: '已有同文规矩；批准会产生重复，请只选一条' })
  }
  for (const sc of bundle.scars ?? []) {
    const text = String(sc.text ?? '').trim()
    if (!text) continue
    const dup = db.prepare("SELECT id FROM self_claims WHERE kind='scar' AND claim = ?").get(text.slice(0, 200))
    candidates.push({ kind: 'scar', text, source: 'bundle' })
    if (dup) conflicts.push({ kind: 'scar', text, note: '已有同文疤；批准会产生重复' })
  }
  for (const [dim, tr] of Object.entries(bundle.traits?.injectable ?? {})) {
    if (!TRAIT_DIMS.includes(dim)) continue
    const existing = db.prepare('SELECT dim FROM traits WHERE dim = ?').get(dim)
    candidates.push({ kind: 'trait', dim, value: Number(tr.value ?? 50), baselineHuman: tr.baselineHuman ?? null, text: `${dim}=${tr.value}`, source: 'bundle' })
    if (existing) conflicts.push({ kind: 'trait', dim, note: '本机已有该维；批准只合并基线（保留本机值）' })
  }
  if (bundle.persona_doc?.text) {
    candidates.push({ kind: 'persona_doc', text: '（人格文档；批准后另存，不覆盖已有）', chars: String(bundle.persona_doc.text).length, source: 'bundle' })
  }

  const importId = `idi_${ulid(now)}`
  try {
    db.prepare(
      `INSERT INTO identity_imports(id, at, status, digest, bundle_json, candidates_json, conflicts_json, import_map_json, approved_by, approved_at)
       VALUES(?,?,?,?,?,?,?,?,?,?)`,
    ).run(importId, at, 'pending', expect, JSON.stringify(bundle), JSON.stringify(candidates), JSON.stringify(conflicts), '{}', null, null)
  } catch (error) {
    return { ok: false, error: `落库失败：${error.message}`, report: null }
  }
  return {
    ok: true,
    importId,
    status: 'pending',
    can_assemble: false,
    candidates,
    conflicts,
    report: {
      importId,
      candidates: candidates.length,
      conflicts: conflicts.length,
      note: '候选不生效；必须显式批准（§11.4-B）',
    },
  }
}

/** 待审导入列表 */
export function listIdentityImports(db, { status = null, limit = 20 } = {}) {
  try {
    const n = Math.max(1, Math.min(100, Number(limit) || 20))
    const rows = status
      ? db.prepare('SELECT id, at, status, candidates_json, conflicts_json FROM identity_imports WHERE status = ? ORDER BY at DESC LIMIT ?').all(status, n)
      : db.prepare('SELECT id, at, status, candidates_json, conflicts_json FROM identity_imports ORDER BY at DESC LIMIT ?').all(n)
    return rows.map((r) => ({ ...r, candidates: safeParse(r.candidates_json, []), conflicts: safeParse(r.conflicts_json, []) }))
  } catch {
    return []
  }
}

/** 读一条导入（含候选与冲突） */
export function getIdentityImport(db, id) {
  try {
    const row = db.prepare('SELECT * FROM identity_imports WHERE id = ?').get(String(id ?? ''))
    if (!row) return null
    return {
      ...row,
      bundle: safeParse(row.bundle_json, null),
      candidates: safeParse(row.candidates_json, []),
      conflicts: safeParse(row.conflicts_json, []),
      import_map: safeParse(row.import_map_json, {}),
    }
  } catch {
    return null
  }
}

/**
 * 批准一条导入：只写 accept 里指定的候选（下标）；其余保持未生效。
 * @returns {{ok:boolean, approved?:number, importMap?:object, error?:string}}
 */
export function approveIdentityImport(args = {}) {
  const { db, id } = args
  const now = args.nowMs ?? Date.now()
  const at = new Date(now).toISOString()
  const rec = getIdentityImport(db, id)
  if (!rec) return { ok: false, error: '导入不存在' }
  if (rec.status !== 'pending') return { ok: false, error: `已处理：${rec.status}` }
  const accept = Array.isArray(args.accept) ? args.accept.map(Number).filter((n) => Number.isInteger(n) && n >= 0) : rec.candidates.map((_, i) => i)
  const map = {}
  try {
    withTx(db, () => {
      for (const idx of accept) {
        const c = rec.candidates[idx]
        if (!c) continue
        if (c.kind === 'constitution') {
          const cur = db.prepare('SELECT body, version FROM constitution ORDER BY version DESC LIMIT 1').get()
          if (!cur) {
            db.prepare('INSERT INTO constitution(id, version, body, locked, created_at) VALUES(?,?,?,?,?)').run(ulid(now), 1, c.body, 1, at)
            map[idx] = 'constitution:v1'
          } else if (cur.body !== c.body) {
            const v = Number(cur.version) + 1
            db.prepare('INSERT INTO constitution(id, version, body, locked, created_at) VALUES(?,?,?,?,?)').run(ulid(now), v, c.body, 1, at)
            map[idx] = `constitution:v${v}`
          } else {
            map[idx] = 'constitution:same'
          }
        } else if (c.kind === 'rule' || c.kind === 'scar') {
          const cid = ulid(now)
          db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run(
            cid, String(c.text).slice(0, 200), c.kind, JSON.stringify([]), 0, 'active', at,
          )
          map[idx] = cid
        } else if (c.kind === 'trait') {
          const existing = db.prepare('SELECT dim FROM traits WHERE dim = ?').get(c.dim)
          if (existing) {
            db.prepare('UPDATE traits SET baseline_human = COALESCE(?, baseline_human) WHERE dim = ?').run(c.baselineHuman ?? null, c.dim)
            map[idx] = `trait:${c.dim}:baseline-merged`
          } else {
            db.prepare(
              `INSERT INTO traits(dim, value, enabled, injection_enabled, evolution_enabled, baseline_human, baseline_model, arc_lo, arc_hi, updated_at)
               VALUES(?,?,?,?,?,?,?,?,?,?)`,
            ).run(c.dim, Number(c.value ?? 50), 1, 0, 1, c.baselineHuman ?? null, null, Number(c.value ?? 50) - 5, Number(c.value ?? 50) + 5, at)
            map[idx] = `trait:${c.dim}:created`
          }
        } else if (c.kind === 'persona_doc' && args.dataDir && rec.bundle?.persona_doc?.text) {
          const target = layout(args.dataDir).persona
          const body = String(rec.bundle.persona_doc.text)
          const dest = statSafe(target) ? target.replace(/\.md$/, `-imported-${now}.md`) : target
          fs.writeFileSync(dest, body, { mode: 0o600 })
          map[idx] = `persona:${path.basename(dest)}`
        }
      }
      db.prepare("UPDATE identity_imports SET status='approved', import_map_json=?, approved_by=?, approved_at=? WHERE id=?").run(
        JSON.stringify(map), String(args.approvedBy ?? 'user'), at, id,
      )
      try {
        db.prepare('INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version, policy_version_id) VALUES(?,?,?,?,?,?,?,?)').run(
          `au_${ulid(now)}`, at, String(args.approvedBy ?? 'user'), 'identity_import_approved', id, null, null, null,
        )
      } catch {}
    })
  } catch (error) {
    return { ok: false, error: error.message }
  }
  return { ok: true, approved: Object.keys(map).length, importMap: map }
}

/** 拒绝一条导入（不写任何生效内容） */
export function rejectIdentityImport(args = {}) {
  const { db, id } = args
  const now = args.nowMs ?? Date.now()
  const at = new Date(now).toISOString()
  try {
    const rec = db.prepare('SELECT status FROM identity_imports WHERE id = ?').get(String(id ?? ''))
    if (!rec) return { ok: false, error: '导入不存在' }
    if (rec.status !== 'pending') return { ok: false, error: `已处理：${rec.status}` }
    db.prepare("UPDATE identity_imports SET status='rejected', approved_by=?, approved_at=? WHERE id=?").run(String(args.approvedBy ?? 'user'), at, id)
    try {
      db.prepare('INSERT INTO audit_logs(id, at, actor, action, target, payload_hash) VALUES(?,?,?,?,?,?)').run(
        `au_${ulid(now)}`, at, String(args.approvedBy ?? 'user'), 'identity_import_rejected', id, null,
      )
    } catch {}
    return { ok: true, status: 'rejected' }
  } catch (error) {
    return { ok: false, error: error.message }
  }
}

function safeParse(text, fallback) {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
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

/** §11.2 一次性交接页：最后两句原话 → 还挂着的事 → 最要紧一句；≤400 字。 */
export function handoverBrief({ quotes = [], openLoops = [], keyLine = '' } = {}) {
  const qs = (Array.isArray(quotes) ? quotes : []).map((x) => String(x ?? '').trim()).filter(Boolean).slice(-2)
  const loops = (Array.isArray(openLoops) ? openLoops : []).map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 3)
  const lines = []
  if (qs.length) lines.push('最后两句：' + qs.join(' / '))
  if (loops.length) lines.push('还挂着：' + loops.join('；'))
  if (keyLine) lines.push('最要紧：' + String(keyLine).slice(0, 120))
  const text = lines.join('\n').slice(0, 400)
  return { ok: true, text, chars: text.length, expires: 'read_once' }
}
