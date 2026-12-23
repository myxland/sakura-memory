#!/usr/bin/env node
/**
 * 对账 CI（§14.3 第一类）：**文档里的数字/名单与代码不一致就红**。
 *
 * 做法：把文档中的权威值作为**断言表**写在这里（每行带文档章节），运行时读代码常量/清单比对。
 * 这样代码被改动、或文档数字被改动而这里没同步，都会红。
 * 目标：<5 秒。
 *
 * 用法：node scripts/check-docs.mjs [--json]
 * 退出码：0 全对；1 有漂移。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as C from '../lib/constants.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const json = process.argv.includes('--json')

const rows = []
const eq = (id, doc, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  rows.push({ id, doc, actual, expected, ok })
}
const ok = (id, doc, detail) => rows.push({ id, doc, actual: detail, expected: detail, ok: true })

// ── 评分数（§4.3）──────────────────────────────────────────
eq('D-01', '§4.3 门槛 threshold = 0.30', C.SCORING.threshold, 0.3)
eq('D-02', '§4.3 w_rel / w_fresh / w_imp = 0.6 / 0.2 / 0.2', C.SCORING.weights, { rel: 0.6, fresh: 0.2, imp: 0.2 })
eq('D-03', '§4.3 α / β / γ = 0.5 / 0.35 / 0.15', C.SCORING.components, { alpha: 0.5, beta: 0.35, gamma: 0.15 })
eq('D-04', '§4.3 新鲜度 A = 0.55 + 0.45·e^(−ln2·Δt/H)', [C.SCORING.freshnessFloor, C.SCORING.freshnessSpan], [0.55, 0.45])
eq('D-05', '§4.3 弱线索系数 0.75', C.SCORING.weakFactor, 0.75)

// ── 半衰期（§4.3）──────────────────────────────────────────
eq('D-06', '§4.3 半衰期 31 / 83 / 139 / 277 / 832', {
  episodic: C.HALF_LIFE_DAYS.episodic,
  affective: C.HALF_LIFE_DAYS.affective,
  social: C.HALF_LIFE_DAYS.social,
  semantic: C.HALF_LIFE_DAYS.semantic,
  procedural: C.HALF_LIFE_DAYS.procedural,
}, { episodic: 31, affective: 83, social: 139, semantic: 277, procedural: 832 })

// ── 名额（§4.4）────────────────────────────────────────────
eq('D-07', '§4.4 名额 6 / 4 / 3 / 1', C.SCORING.quotaTiers.map((t) => t.quota), [6, 4, 3, 1])

// ── 预算（§6.5 / §13.1）────────────────────────────────────
eq('D-08', '§6.5 内容预算合计 2050（600+120+250+400+300+200+180）', C.BUDGET.contentTotal, 2050)
eq('D-09', '§13.1 注入固定开销 ≤2650（含工具 schema 600）', C.BUDGET.sendTotal, 2650)
eq('D-10', '§6.6 人格文档 2800（1800–8000）', [C.BUDGET.personaDoc, C.BUDGET.personaDocMin, C.BUDGET.personaDocMax], [2800, 1800, 8000])

// ── 在场（§7）──────────────────────────────────────────────
eq('D-11', '§7.2 最小间隔 45 分钟', C.PRESENCE.minGapMs, 45 * 60 * 1000)
eq('D-12', '§7.2 热窗 10 分钟', C.PRESENCE.hotWindowMs, 10 * 60 * 1000)
eq('D-13', '§7.1 每日 / 每周额度 2 / 10', [C.PRESENCE.dailyDefault, C.PRESENCE.weeklyDefault], [2, 10])

// ── 版本分层（§13.6：8 个，不得合并）───────────────────────
{
  const need = ['EVENT_SCHEMA_VERSION', 'SEMANTIC_SCHEMA_VERSION', 'DB_SCHEMA_VERSION', 'PERSONA_SCHEMA_VERSION', 'ASSEMBLY_FORMAT_VERSION', 'POLICY_VERSION', 'ALGORITHM_VERSION', 'CONFIG_VERSION']
  const missing = need.filter((k) => C.VERSIONS[k] === undefined)
  rows.push({ id: 'D-14', doc: '§13.6 八个版本号齐全', actual: missing.length === 0 ? '8/8' : `缺 ${missing.join(',')}`, expected: '8/8', ok: missing.length === 0 })
}

// ── 错误码（附录 B：13 个）────────────────────────────────
{
  const errFile = path.join(repo, 'lib', 'errors.js')
  const text = fs.readFileSync(errFile, 'utf8')
  const codes = [...text.matchAll(/^  ([A-Z][A-Z0-9_]+):\s*\{\s*http:/gm)].map((m) => m[1])
  rows.push({ id: 'D-15', doc: '附录 B 公共错误码 13 个', actual: codes.length, expected: 13, ok: codes.length === 13 })
}

// ── 工具名（§13.1 / 附录 A）───────────────────────────────
{
  const idx = fs.readFileSync(path.join(repo, 'lib', 'index.js'), 'utf8')
  const names = [...idx.matchAll(/name: '(mind_[a-z_]+)'/g)].map((m) => m[1])
  const need = ['mind_recall', 'mind_remember', 'mind_correct', 'mind_forget', 'mind_report', 'mind_persona', 'mind_selfcheck', 'mind_backup']
  const missing = need.filter((n) => !names.includes(n))
  rows.push({ id: 'D-16', doc: '§13.1 八个记忆工具都在', actual: missing.length ? `缺 ${missing.join(',')}` : `${names.length} 个工具`, expected: '八件套齐全', ok: missing.length === 0 })
}

// ── 包名与模块 id（宿主契约）──────────────────────────────
{
  const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
  const client = fs.readFileSync(path.join(repo, 'client.js'), 'utf8')
  const idm = /window\.__ModuleLoader__\.load\(\{\s*id:\s*'([^']+)'/.exec(client)
  const same = idm && idm[1] === pkg.name && pkg.name === 'sakura-memory'
  rows.push({ id: 'D-17', doc: '包名 = 客户端模块 id = sakura-memory', actual: `${pkg.name} / ${idm?.[1] ?? '(无)'}`, expected: 'sakura-memory / sakura-memory', ok: Boolean(same) })
}

// ── 事件类型（附录 E.1）──────────────────────────────────
{
  const need = ['utterance', 'revise', 'refusal', 'scar_candidate', 'rule_proposed', 'dream', 'reunion', 'evidence_link', 'user_correction', 'system_audit']
  const missing = need.filter((t2) => !C.EVENT_TYPES.includes(t2))
  rows.push({ id: 'D-18', doc: '附录 E.1 十种基础事件类型都在', actual: missing.length ? `缺 ${missing.join(',')}` : `${C.EVENT_TYPES.length} 种`, expected: '十种齐全', ok: missing.length === 0 })
}

// ── 方法面（附录 A：14 内部 + 4 契约 = 18；当前实现扩展到 23）──
{
  const { __methods } = await import('../lib/api.js')
  const count = __methods.length
  // 文档已更新为 23（§13.1 与附录 A：新增 self.propose / self.commit）
  const allowed = [23]
  rows.push({
    id: 'D-19',
    doc: '§13.1 / 附录 A 方法数 23（含 self.propose / self.commit）',
    actual: count,
    expected: allowed.join(' 或 '),
    ok: allowed.includes(count),
  })
}

const failed = rows.filter((r) => !r.ok)
if (json) {
  console.log(JSON.stringify({ ok: failed.length === 0, rows }, null, 2))
} else {
  console.log('# 对账 CI（文档数字 / 名单 ↔ 代码）')
  console.log('')
  console.log('| 项 | 文档依据 | 代码 | 期望 | 结果 |')
  console.log('|---|---|---|---|---|')
  for (const r of rows) {
    console.log(`| ${r.id} | ${r.doc} | ${JSON.stringify(r.actual).slice(0, 60)} | ${JSON.stringify(r.expected).slice(0, 60)} | ${r.ok ? '✅' : '❌ 漂移'} |`)
  }
  console.log('')
  console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
}
process.exit(failed.length > 0 ? 1 : 0)
