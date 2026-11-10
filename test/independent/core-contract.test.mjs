/**
 * 独立契约检查：设计文档 §4（数据模型） + §5（记忆模型）本批应成立的部分
 *
 * 判据来源：**只有** `心智系统-总体设计-<PINNED_DOC_VERSION>.md`（版本由 `test/_doc.mjs` 的
 * `PINNED_DOC_VERSION` 钉死；本文件内不写死版本号）。
 *   · 能解析就解析（表行 / 反引号标识符 / 公式数字），解析不了才硬编码，并标注所在小节。
 *   · 期望值绝不从被检查模块里读回来再跟它自己比（除"记账 vs 文档"这类一致性核对）。
 *   · 双向：既查"文档要求的东西实现里有"，也查"实现里有文档没有的东西"。
 *
 * 本文件不读 `next/test/*.test.mjs` / `mutants.mjs`，不复用其判据。
 *
 * ── 「纯函数版 / 作业版」成对清单 ──────────────────────────────────────────
 * 同一能力常有**两层实现**：好测的纯函数，和真正写库/改数据的作业。
 * 只测纯函数会放过"作业层改了计龄、漏写字段、只改返回值不改数据"这类变异
 * （B2-E07/E08 的归档计龄、B2-M01 的同 hash 合并都是这样活下来的）。
 * 凡下表任一能力，判据作者必须**各写一套**：
 *   §4.4   updatesUserAccess（纯）          / recordAccess（写 access_log + 更新列）
 *   §5.2   similarity2Gram·contentHashOf（纯）/ dedupeOrMerge（写库合并）
 *   §5.3   decayFactor·reinforceMemory（纯）/ 强化落库路径（批 3 起）
 *   §5.6.2 fuse·admit·interference（纯）    / 召回管线（批 3 起）
 *          ↑ 两者**输入不同**：纯排序吃"已经打好分的候选列表"，管线还要负责
 *            融合 → 准入 → 干扰 → MMR → finalMin → topK 的**串联**。
 *            只测纯排序会漏掉"串联顺序错"（例如先 MMR 后干扰）——
 *            这类错误在返回值上看着都对，必须对着最终候选集/顺序断言。
 *   §5.6.3 tierOf·nextTier（纯）            / 呈现与降档管线（批 3 起）
 *   §5.7   lifecycleState（纯）             / applyLifecycle（写 status + dormant_since + 事件）
 * 本文件已覆盖的成对：§5.7（纯 12 + 作业 5）、§5.2（"可插入" + "合并后库里只有一行"）。
 * 其余成对在对应批次补；作业层断言一律用**独立 in-memory 库**，不污染共享夹具。
 *
 * 运行：node next/test/independent/core-contract.test.mjs
  * 断言 id 前缀 = CC —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import * as C from '../../core/constants.js'
import { halfLifeOf, decayWithWarning } from '../../core/decay.js'
import * as DECAY from '../../core/decay.js'
import * as EVAL from '../../core/eval.js'
import { getParam, getAllParams, setParam, resetParams, PARAM_DEFAULTS } from '../../core/params.js'
import { PENDING_IMPLEMENTATIONS, pendingIds, pendingById, ledgerProblems, anchorMissingIds, overdue, SECTION_OWNERSHIP, ownerBatchOf, DOC_SELF_INCONSISTENCIES } from '../../core/pending.js'
import { PINNED_DOC_VERSION } from '../_doc.mjs'
import * as M from '../../core/memory.js'
import * as E from '../../core/epistemic.js'
import * as T from '../../core/retention.js'
import * as R from '../../core/recall.js'
import * as EV from '../../core/events.js'
import * as CS from '../../core/consolidation.js'
import * as CHN from '../../core/channels.js'
import * as ASM from '../../core/assembly.js'
import * as EMO from '../../core/emotion.js'
import * as REL from '../../core/relation.js'
import * as LK from '../../core/locks.js'
import * as COG from '../../core/cog.js'
import * as LRN from '../../core/learn.js'
import * as DLM from '../../core/dlcm.js'
import * as SEC from '../../core/security.js'
import * as PRS from '../../core/persona.js'
import * as API from '../../core/api.js'
import * as ARCH from '../../core/archive.js'
import * as REG from '../../core/registry.js'
import { RESERVED_TABLES, DOC_DIRECTIONAL_CONFLICTS, ENUM_OWN, CONSTRAINT_OWN, INDEX_OWN, COLUMN_EXTRA_OWN, TABLE_LEDGER, EXTRA_TABLES, DATA_OWNERSHIP, INFRA_TABLES, UNBUILT_TABLES, TRIGGER_OWN, ownerOfTable, enumProblems, constraintProblems, indexProblems, columnExtraProblems, tableProblems, registrySnapshot, registryProblems,
} from '../../core/registry.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORE = path.resolve(HERE, '..', '..', 'core')
/**
 * 设计文档定位（工程迁到新仓 `PersonalMemory` 后修订）。
 * ① **仓库根优先**：`test/independent/` 的上两级 = 仓库根，文档就在根上；
 * ② `--doc=` 可显式覆盖（换基准时用，命令行留痕）；
 * ③ **不做"向上逐级找 .git"**：那会把仓库根变成运行时变量，上层若有另一个 `.git` 会静默换锚；
 * ④ 兜底保留旧工作区路径**只是为了不让人"临时跑不了"**，但它一旦被用到，
 *    下面的「锚必须在本仓库内」断言会**红**——即"能用"和"合规"分开。
 * ⑤ **版本号不再写字面量**：文件名由 `test/_doc.mjs` 的 `PINNED_DOC_VERSION` 生成。
 *    原来这里硬编码 `v3.2.6`，切锚到 v3.2.7 后本文件仍悄悄读旧文档（18 份里唯一漏网的），
 *    实测表现是"其余文件换锚、它不换"，于是同一份 DOC_SELF_INCONSISTENCIES 被判红
 *    （本文件与 batch8-compaction 的 B15-06 各自实测一次文档失守点，两份文档必然互相打架）。
 *
 * **为什么本文件不直接 `loadPinnedDoc()`（而只借它的版本号）——不是漏改，是刻意的：**
 *   · `loadPinnedDoc()` 把"找文档"这件事收进一个函数，找不到就 throw；本文件要的是**先判后判**：
 *     先看"文档到底落在哪"（`--doc=` 覆盖 / 仓库根 / 旧工作区兜底），再用「锚必须在本仓库根」这条
 *     断言**自己**判"这次是不是静默换锚了"。若直接调用它，第 4 条兜底路径就消失了，
 *     "落到了旧工作区"这种事故会变成"直接抛错退出"，判据失去一条可命名的失败项（而不是多一条绿）。
 *   · 本文件另有一条契约：**判据文件本身被改坏时仍要能定位文档**（它是变异检验的基线之一），
 *     所以它不依赖 `_doc.mjs` 的加载逻辑，只依赖那个常量（常量被改坏 → PINNED_DOC_VERSION 变 →
 *     文件名跟着变 → B0/锚断言立刻红，故障可见而不是静默）。
 */
const REPO_ROOT = path.resolve(HERE, '..', '..')
const DOC_NAME = `心智系统-总体设计-${PINNED_DOC_VERSION}.md`
const DOC_ARG = process.argv.find((a) => a.startsWith('--doc='))
const DOC_CANDIDATES = [
  ...(DOC_ARG ? [path.resolve(DOC_ARG.slice('--doc='.length))] : []),
  path.join(REPO_ROOT, DOC_NAME),
  path.join('E:\\WorkSpace\\DshMemory', DOC_NAME), // 旧工作区（冻结副本），仅兜底
]
const DOC_PATH = DOC_CANDIDATES.find((p) => fs.existsSync(p))

const DAY = 86400000
const NOW = Date.parse('2026-11-09T04:00:00.000Z') // 固定"现在"，让所有时间断言可复现
const iso = (ms) => new Date(ms).toISOString()

/* ══════════════════════════ 断言框架 ══════════════════════════ */
let pass = 0
let fail = 0
const failures = []
let section = ''

function t(name, fn) {
  try {
    fn()
    pass += 1
    console.log(`  ✓ ${name}`)
  } catch (e) {
    fail += 1
    failures.push({ section, name, msg: e?.message || String(e) })
    console.log(`  ✗ ${name}\n      ${e?.message || e}`)
  }
}
function eq(actual, expected, what) {
  const a = JSON.stringify(actual)
  const b = JSON.stringify(expected)
  if (a !== b) throw new Error(`${what}：实现=${a}，文档=${b}`)
}
function ok(cond, msg) {
  if (!cond) throw new Error(msg)
}
function close(actual, expected, tol, what) {
  if (typeof actual !== 'number' || Number.isNaN(actual)) throw new Error(`${what}：不是数字（${actual}）`)
  if (!(Math.abs(actual - expected) <= tol)) throw new Error(`${what}：实现=${actual}，文档期望=${expected}（容差 ${tol}）`)
}
function sameSet(actual, expected, what) {
  const a = [...new Set(actual)].sort()
  const b = [...new Set(expected)].sort()
  const missing = b.filter((x) => !a.includes(x))
  const extra = a.filter((x) => !b.includes(x))
  if (missing.length || extra.length) {
    throw new Error(`${what}：缺失 [${missing.join(',')}]，多出 [${extra.join(',')}]`)
  }
}
function hardFail(msg) {
  console.error(`\n致命：${msg}`)
  console.error(`结果：0 通过 / 1 失败`)
  process.exit(1)
}
if (!DOC_PATH) hardFail(`找不到设计文档 ${DOC_NAME}`)
const DOC = fs.readFileSync(DOC_PATH, 'utf8')
{
  /* 锚自检（第一件事）：默认路径必须落在**本仓库**内 —— 旧工作区那份是冻结副本，
     一旦被判据悄悄读走，所有"文档实测"都变成在另一份文档上做的（静默换锚）。 */
  t('判据自检·锚：默认设计文档必须位于本仓库根（不得落到旧工作区/别的仓库；--doc= 显式覆盖除外）', () => {
    if (DOC_ARG) { ok(true, ''); return }
    const rel = path.relative(REPO_ROOT, DOC_PATH)
    ok(!rel.startsWith('..') && !path.isAbsolute(rel),
      `设计文档落在仓库外：${DOC_PATH}（仓库根=${REPO_ROOT}）—— 静默换锚，请修路径或显式 --doc=`)
    eq(path.basename(DOC_PATH), DOC_NAME, '钉死版本的文件名（必须与 _doc.mjs 的 PINNED_DOC_VERSION 一致）')
  })
}
const SQL = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
const DECAY_SRC = fs.readFileSync(path.join(CORE, 'decay.js'), 'utf8')

/* ══════════════════════════ 文档解析工具 ══════════════════════════ */
const DL = DOC.split(/\r?\n/)
function headingIndex(re) {
  const i = DL.findIndex((l) => re.test(l))
  if (i < 0) throw new Error(`文档里找不到章节：${re}`)
  return i
}
function docSection(startRe, endRe) {
  const s = headingIndex(startRe)
  let e = DL.length
  for (let i = s + 1; i < DL.length; i += 1) if (endRe.test(DL[i])) { e = i; break }
  return DL.slice(s, e).join('\n')
}
/** markdown 表格行 → 单元格数组（去掉表头与分隔行） */
function cellRows(text) {
  return text
    .split(/\r?\n/)
    .filter((l) => l.startsWith('|'))
    .filter((l) => !/^\|[\s:|-]+\|$/.test(l))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
}
function grab(re, src, label, group = 1) {
  const m = src.match(re)
  if (!m) throw new Error(`文档解析失败：${label}（正则 ${re}）`)
  return m[group]
}
const num = (s) => Number(String(s).replace(/[^\d.]/g, ''))
const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const unq = (s) => String(s).replace(/`/g, '').replace(/\*/g, '').trim()

/* ══════════════════════════ 解析设计文档（唯一权威） ══════════════════════════ */
let D
try {
  /* ── §4.1 四级口径 ── */
  const s41 = docSection(/^### 4\.1 /, /^#{1,3} /)
  const tier = {}
  for (const c of cellRows(s41)) tier[unq(c[0])] = num(c[1])

  /* ── §4.2 memories 核心列（反引号内容按逗号拆开） ── */
  const s42 = docSection(/^### 4\.2 /, /^#{1,3} /)
  const docCols = []
  for (const c of cellRows(s42)) {
    if (unq(c[0]) === '列') continue
    for (const m of c[0].matchAll(/`([^`]+)`/g)) {
      for (const piece of m[1].split(',')) {
        const id = piece.trim()
        if (/^[A-Za-z_][A-Za-z_0-9]*$/.test(id)) docCols.push(id)
      }
    }
  }

  /* ── §4.3 43 张逻辑表 + ★ ── */
  const s43 = docSection(/^### 4\.3 /, /^#{1,3} /)
  const docTables = []
  const docStar = []
  for (const c of cellRows(s43)) {
    if (unq(c[0]) === '域') continue
    for (const item of c[1].split('/')) {
      // 只认"以表名开头"的条目；`quarantine`★（…`status`…）这类注解里出现的反引号不算表
      const m = item.trim().match(/^`([a-z_0-9]+)`(★?)(.*)$/)
      if (!m) continue
      docTables.push(m[1])
      if (m[2] === '★') docStar.push(m[1])
      if (m[3].trim() && !m[3].trim().startsWith('（')) throw new Error(`§4.3 行为异常：${m[1]}${m[3]}`)
    }
  }

  /* ── §4.4 actor / access_source 枚举 + 合取规则 ── */
  const s44 = docSection(/^### 4\.4 /, /^#{1,3} /)
  const actors = []
  const sources = []
  {
    const rows = cellRows(s44)
    const iActor = rows.findIndex((r) => unq(r[0]) === 'actor' && unq(r[1]) === '含义')
    const iSource = rows.findIndex((r) => unq(r[0]) === 'access_source' && unq(r[1]) === '含义')
    if (iActor < 0 || iSource < 0) throw new Error('§4.4 找不到 actor / access_source 枚举表')
    for (const r of rows.slice(iActor + 1, iSource)) if (/^[a-z_]+$/.test(unq(r[0]))) actors.push(unq(r[0]))
    for (const r of rows.slice(iSource + 1)) if (/^[a-z_]+$/.test(unq(r[0]))) sources.push(unq(r[0]))
  }
  const conj = s44.match(/只有 `actor=([a-z]+)` 且 `access_source ∈ \{([^}]+)\}`/)
  if (!conj) throw new Error('§4.4 找不到 last_user_accessed_at 的合取判定句')
  const userActor = conj[1]
  const userSources = conj[2].split(',').map((s) => s.trim())

  /* ── §4.4 / §5.3 时间字段参与哪条轴（✅/❌ 表） ── */
  const s53sec = docSection(/^### 5\.3 /, /^#{1,3} /)
  const axisRows = cellRows(s53sec).filter((c) => /^[_a-z]+$/.test(unq(c[0])) && /[❌✅]/.test(c[2] || ''))
  const decayAxisFields = axisRows.filter((c) => c[2].startsWith('✅')).map((c) => unq(c[0]))
  const lifecycleAxisFields = axisRows.filter((c) => c[3].startsWith('✅')).map((c) => unq(c[0]))

  /* ── §4.5 双轴取值 ── */
  const s45 = docSection(/^### 4\.5 /, /^#{1,3} /)
  const splitVals = (s) => s.split('/').map((x) => unq(x)).filter(Boolean)
  const epistemicRow = cellRows(s45).find((c) => unq(c[0]) === 'epistemic_status')
  const statusRow = cellRows(s45).find((c) => unq(c[0]).startsWith('status'))
  if (!epistemicRow || !statusRow) throw new Error('§4.5 找不到两轴取值行')
  const docEpistemic = splitVals(epistemicRow[1])
  const docStatus = splitVals(statusRow[1])

  /* ── §5.4 origin 五值（§4.2 只说"谁说的"，逐字取值在 §5.4 表里） ── */
  const s54 = docSection(/^### 5\.4 /, /^#{1,3} /)
  const originRow = cellRows(s54).find((c) => unq(c[0]) === 'origin')
  if (!originRow) throw new Error('§5.4 找不到 origin 取值行')
  const docOrigin = splitVals(originRow[1])

  /* ── §6.5 关系四维（常量在 values.js 里，属本批可查） ── */
  const s65 = docSection(/^### 6\.5 /, /^#{1,3} /)
  const docRelation = {}
  {
    // 关系表是 §6.5 里唯一的四列表：首列形如「熟悉 familiarity」/「情绪债 mood_debt」
    const rows = cellRows(s65).filter((c) => c.length === 4 && /[a-z_]{3,}$/i.test(c[0].split(/\s+/).pop()))
    if (rows.length !== 4) throw new Error(`§6.5 关系四维表应 4 行，解析到 ${rows.length} 行`)
    for (const c of rows) {
      const name = c[0].split(/\s+/).pop()
      const update = c[1]
      const decayCell = c[2]
      const entry = {}
      const nums = [...update.matchAll(/[+−-]\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]))
      if (nums.length >= 1) entry.gain = Math.abs(nums[0])
      if (nums.length >= 2) {
        // 第二个数可能是"冲突扣减"也可能专指"被欺骗"，由文档用词决定
        if (/欺骗/.test(update)) entry.deceive = Math.abs(nums[1])
        else entry.loss = Math.abs(nums[1])
      }
      const hl = decayCell.match(/半衰期\s*(\d+)\s*天/)
      if (hl) entry.halfLifeDays = Number(hl[1])
      entry.decay = !/不衰减/.test(decayCell)
      if (entry.decay && !hl) throw new Error(`§6.5 ${name} 写了衰减但没给半衰期`)
      docRelation[name] = entry
    }
  }

  /* ── §5.1 显著性权重 / 门限 ── */
  const s51 = docSection(/^### 5\.1 /, /^#{1,3} /)
  const docWeights = {}
  for (const m of s51.matchAll(/\.(\d+)·([a-z]+)/g)) docWeights[m[2]] = Number(`0.${m[1]}`)
  const gateThreshold = Number(grab(/显著性门（阈值\s*([\d.]+)）/, s51, '§5.1 显著性门阈值'))

  /* ── §5.3 衰减/强化公式参数 ── */
  const alpha = Number(grab(/τ_eff = τ_type · \(1 \+ ([\d.]+)·ln\(1\+S\)\)/, s53sec, '§5.3 alpha'))
  const gain = Number(grab(/Δmemory_strength = ([\d.]+) ·/, s53sec, '§5.3 gain(0.45)'))
  const spacingScale = Number(grab(/spacing = min\(1, ln\(1 \+ 相隔天数\)\/(\d+)\)/, s53sec, '§5.3 spacing 分母(3)'))
  const rFloor = Number(grab(/地板 ([\d.]+)/, s53sec, '§5.3 地板(0.02)'))
  const reviewDiscount = Number(grab(/reviewDiscount × Δmemory_strength\s+# 默认 ([\d.]+)/, s53sec, '§5.3 reviewDiscount(0.5)'))
  const sb = s53sec.match(/S \+= ([\d.]+)（首次）\/ \+([\d.]+)（成功提取）\/ \+([\d.]+)（高唤醒 ≥([\d.]+)）/)
  if (!sb) throw new Error('§5.3 找不到 S 三档增量行')
  const sBumps = { first: Number(sb[1]), retrieve: Number(sb[2]), high: Number(sb[3]) }
  const highArousal = Number(sb[4])

  /* ── §5.3 / §5.3.2 H 与 τ 对照表 ── */
  const docH = {}
  const docTau = {}
  for (const m of s53sec.matchAll(/^\| (identity|semantic|social|procedural|episodic|affective|prospective) \| ([∞\d]+) \| ([∞\d]+)/gm)) {
    docH[m[1]] = m[2] === '∞' ? Infinity : Number(m[2])
    docTau[m[1]] = m[3] === '∞' ? Infinity : Number(m[3])
  }
  const s532 = docSection(/^#### 5\.3\.2 /, /^#{1,4} /)
  const fallbackType = grab(/参数也没有则取 `(\w+)` 默认/, s532, '§5.3.2 未登记回退类型')
  const noDecayProse = [...s532.matchAll(/`(identity|prospective)`/g)].map((m) => m[1])

  /* ── §5.6.3 三档精度 + 详情卡 ── */
  const s563 = docSection(/^#### 5\.6\.3 /, /^#{1,4} /)
  const precRows = {}
  for (const c of cellRows(s563)) if (['gist', 'detail', 'quote'].includes(unq(c[0]))) precRows[unq(c[0])] = c
  if (Object.keys(precRows).length !== 3) throw new Error('§5.6.3 三档表格解析不全')
  const gistRange = precRows.gist[3].match(/(\d+)[–-](\d+) 字/)
  const detailVol = precRows.detail[3].match(/≤(\d+) 字[，,]\s*(\d+) 张\/轮/)
  const detailWhen = precRows.detail[2]
  const quoteMax = precRows.quote[3].match(/≤(\d+) 字/)
  const cardRange = s563.match(/按天生成（(\d+)[–-](\d+) 字）/)
  const cardValid = s563.match(/默认 (\d+) 天/)
  if (!gistRange || !detailVol || !quoteMax || !cardRange || !cardValid) throw new Error('§5.6.3 数字解析不全')
  const docPrec = {
    gistMinChars: Number(gistRange[1]),
    gistMaxChars: Number(gistRange[2]),
    detailMaxChars: Number(detailVol[1]),
    detailPerTurn: Number(detailVol[2]),
    detailMaxDays: Number(grab(/≤(\d+) 天/, detailWhen, '§5.6.3 detail ≤7 天')),
    detailArousalMin: Number(grab(/arousal ≥([\d.]+)/, detailWhen, '§5.6.3 arousal ≥0.7')),
    quoteMaxChars: Number(quoteMax[1]),
  }
  const docCard = { minChars: Number(cardRange[1]), maxChars: Number(cardRange[2]), validDays: Number(cardValid[1]) }

  /* ── §5.7 生命周期 ── */
  const s57 = docSection(/^### 5\.7 /, /^### 5\.8 /)
  const dormantDays = Number(grab(/距 \*\*生命周期参考时间\*\* ≥(\d+) 天/, s57, '§5.7 180 天'))
  const archiveDays = Number(grab(/再 ≥(\d+) 天/, s57, '§5.7 再 90 天'))
  const restoreMax = Number(grab(/每次 ≤(\d+) 条/, s57, '§5.7 每次 ≤3 条'))
  const anchorBlock = grab(/lifecycle_anchor\(m\) = max\(([\s\S]*?)\)/, s57, '§5.7 lifecycle_anchor')
  const anchorFields = [...anchorBlock.matchAll(/^\s*([a-z_]+)\s*(?:[,)]|$)/gm)].map((m) => m[1])

  /* ── §9.2 事件名 / §10.1 隐私两轴（§4.2 列的取值域来源） ── */
  const s92 = docSection(/^### 9\.2 /, /^#{1,3} /)
  const docEvents = [...grab(/事件：([\s\S]*?)。/, s92, '§9.2 事件清单').matchAll(/`([a-z_.]+)`/g)].map((m) => m[1])
  const s101 = docSection(/^### 10\.1 /, /^### 10\.2 /)
  const sensitivityRow = cellRows(s101).find((c) => unq(c[0]) === 'sensitivity')
  const cloudRow = cellRows(s101).find((c) => unq(c[0]) === 'cloud_policy')
  if (!sensitivityRow || !cloudRow) throw new Error('§10.1 找不到 sensitivity / cloud_policy 取值行')
  const docSensitivity = splitVals(sensitivityRow[1])
  const docCloud = splitVals(cloudRow[1])

  D = {
    tier, docCols, docTables, docStar, actors, sources, userActor, userSources,
    decayAxisFields, lifecycleAxisFields, docEpistemic, docStatus,
    docWeights, gateThreshold, alpha, gain, spacingScale, rFloor, reviewDiscount, sBumps, highArousal,
    docH, docTau, fallbackType, noDecayProse, docPrec, docCard,
    dormantDays, archiveDays, restoreMax, anchorFields, docEvents, docSensitivity, docCloud,
    docOrigin, docRelation,
  }
} catch (e) {
  hardFail(`解析设计文档失败（判据无法建立）：${e.message}`)
}

/* ══════════════════════════ 打开 DDL ══════════════════════════ */
let db
try {
  db = new DatabaseSync(':memory:')
  db.exec(SQL)
} catch (e) {
  hardFail(`schema.sql 无法执行：${e.message}`)
}
const SHADOW = /^memory_fts(_tri)?_(data|idx|content|docsize|config)$/
const ddlTables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table'")
  .all()
  .map((r) => r.name)
  .filter((n) => !SHADOW.test(n) && n !== 'sqlite_sequence')
const memCols = db.prepare('PRAGMA table_info(memories)').all().map((c) => c.name)
/** 某表在 registry 里登记的"文档外多出的列" */
const extraColsOf = (table) => COLUMN_EXTRA_OWN.filter((c) => c.table === table).map((c) => c.column)

const q = (v) => (typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
let seq = 0
const ins = (table, row) =>
  db.exec(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map((k) => q(row[k])).join(',')})`)
const memRow = (over = {}) => ({ id: `m${(seq += 1)}`, memory_type: 'episodic', gist: 'g', created_at: '2026-01-01T00:00:00Z', ...over })
const accepts = (fn, what) => { try { fn() } catch (e) { throw new Error(`${what}：应被接受却被数据库拒绝 → ${e.message}`) } }
const rejects = (fn, what) => { try { fn() } catch { return } throw new Error(`${what}：应被拒绝却写入成功`) }

/* ══════════════════════════ 文档公式的独立实现（期望值来自 §5.3 / §5.3.2） ══════════════════════════ */
const LN2 = Math.log(2)
function expectDecay({ H, r0 = 1, S = 0, days }) {
  if (H === Infinity) return r0 // §5.3.2 无穷分支：恒为 R_0
  const tau = (H / LN2) * (1 + D.alpha * Math.log1p(S))
  return Math.max(D.rFloor, r0 * Math.exp(-days / tau))
}
function expectReinforce({ H, S = 0, r0 = 1, days, first, arousal = 0 }) {
  const current = expectDecay({ H, S, r0, days })
  const spacing = Math.min(1, Math.log1p(days) / D.spacingScale)
  const delta = ((D.gain * (1 - current) * (1 + spacing)) / Math.sqrt(1 + S)) * D.reviewDiscount
  const next = Math.min(1, Math.max(D.rFloor, current + delta))
  const bump = first ? D.sBumps.first : arousal >= D.highArousal ? D.sBumps.high : D.sBumps.retrieve
  return { current, spacing, delta, next, sStrength: S + bump }
}

console.log(`判据文档：${DOC_PATH}`)
console.log(
  `文档解析结果：逻辑表 ${D.docTables.length} / ★ ${D.docStar.length} / §4.1 ${D.tier['逻辑模型目录']}·${D.tier['MVP 设计范围']}·${D.tier['SQL 文件落地']}·${D.tier['实现统计']}` +
    ` / memories 列 ${D.docCols.length}`,
)

/* ══════════════════════════ §4.1 四级口径 ══════════════════════════ */
section = '§4.1 四级口径'
console.log('\n── §4.1 表的四级口径')
t('§4.1 文档口径 43 / 29 / 13 / 64 可解析', () => {
  eq([D.tier['逻辑模型目录'], D.tier['MVP 设计范围'], D.tier['SQL 文件落地'], D.tier['实现统计']], [43, 29, 13, 64], '§4.1 四级数字')
})
t('§4.1 的 43 = §4.3 表格逐项计数', () => {
  eq(D.docTables.length, D.tier['逻辑模型目录'], '§4.3 表数 vs §4.1 逻辑目录')
})
t('§4.1 的 29 = §4.3 中 ★ 的逐项计数', () => {
  eq(D.docStar.length, D.tier['MVP 设计范围'], '§4.3 ★ 数 vs §4.1 MVP')
})
t('§4.3 表名无重复（43 个互不相同）', () => {
  eq(new Set(D.docTables).size, D.docTables.length, '§4.3 表名去重后数量')
})

const ledgerNames = TABLE_LEDGER.map((t) => t.name)
const ledgerLogical = TABLE_LEDGER.filter((t) => t.logical).map((t) => t.name)
const ledgerMvp = TABLE_LEDGER.filter((t) => t.mvp).map((t) => t.name)

t('§4.1 DDL 表集合 == TABLE_LEDGER 的名字集合（双向，多一张少一张都红）', () => {
  sameSet(ddlTables, ledgerNames, 'sqlite_master 的表 vs registry.TABLE_LEDGER')
})
t('§4.1 逻辑表数 = 43（单独断言，不看总数）', () => {
  eq(ledgerLogical.length, 43, 'TABLE_LEDGER 里 logical:true 的条数')
})
t('§4.1 ★（MVP）表数 = 29（单独断言，不看总数）', () => {
  eq(ledgerMvp.length, 29, 'TABLE_LEDGER 里 mvp:true 的条数')
})
t('§4.1 表级下限（文档与台账同时被删一张也拦得住）', () => {
  ok(D.docTables.length >= 43, `文档 §4.3 只解析出 ${D.docTables.length} 张表（下限 43）`)
  ok(ddlTables.length >= 45, `DDL 只有 ${ddlTables.length} 张表（下限 45 = 43 逻辑 + 2 文档外）`)
  ok(TABLE_LEDGER.length >= 45, `TABLE_LEDGER 只有 ${TABLE_LEDGER.length} 条（下限 45）`)
})
t('§4.1 文档口径里的 13 / 64 不得被当成"本版 DDL 表数"', () => {
  ok(ddlTables.length !== D.tier['SQL 文件落地'], `DDL 表数正好是 §4.1 的 13（旧 SQL 落地口径），口径被混淆`)
  ok(ddlTables.length !== D.tier['实现统计'], `DDL 表数正好是 §4.1 的 64（旧运行库口径），口径被混淆`)
})

/* ══════════════════════════ §4.2 memories 核心列 ══════════════════════════ */
section = '§4.2 memories 列'
console.log('\n── §4.2 memories 核心列（逐列）')
t('§4.2 解析出 42 列（与 §4.1 记账口径一致）', () => {
  eq(D.docCols.length, 42, '§4.2 列数')
})
for (const col of D.docCols) {
  t(`§4.2 memories.${col} 存在`, () => {
    ok(memCols.includes(col), `memories 缺列 ${col}（PRAGMA table_info 实际有：${memCols.length} 列）`)
  })
}
t('§4.2 反向：memories 的列 == 文档核心列 ∪ COLUMN_EXTRA_OWN（多一列少一列都红）', () => {
  sameSet(memCols, [...D.docCols, ...extraColsOf('memories')], 'memories 的列 vs 文档 §4.2 ∪ registry 登记')
})
t('§4.2 数量下限（文档与登记同时被删一列也拦得住）', () => {
  ok(D.docCols.length >= 42, `文档 §4.2 只解析出 ${D.docCols.length} 列（下限 42）`)
  ok(memCols.length >= 46, `memories 只有 ${memCols.length} 列（下限 46 = 文档 42 + 登记 4）`)
})

/* ══════════════════════════ §4.3 43 张逻辑表 ══════════════════════════ */
section = '§4.3 43 张逻辑表'
console.log('\n── §4.3 43 张逻辑表（逐张）')
for (const tbl of D.docTables) {
  t(`§4.3 表 ${tbl} 已建`, () => {
    ok(ddlTables.includes(tbl), `schema.sql 未建 §4.3 要求的表 ${tbl}`)
  })
}
t('§4.3 EXTRA_TABLES：每张都必须真的建了，且不得出现在文档 §4.3（否则不算"文档外"）', () => {
  const notBuilt = EXTRA_TABLES.filter((n) => !ddlTables.includes(n))
  ok(notBuilt.length === 0, `EXTRA_TABLES 里有表没建：${notBuilt.join(',')}`)
  const inDoc = EXTRA_TABLES.filter((n) => D.docTables.includes(n))
  ok(inDoc.length === 0, `EXTRA_TABLES 里有表已在文档 §4.3 中登记，不算"文档外"：${inDoc.join(',')}`)
  const undeclared = ddlTables.filter((n) => !D.docTables.includes(n))
  sameSet(undeclared, EXTRA_TABLES, 'DDL 里多出来的表 vs EXTRA_TABLES')
  sameSet(TABLE_LEDGER.filter((t) => !t.logical).map((t) => t.name), EXTRA_TABLES, 'TABLE_LEDGER 标为文档外的表 vs EXTRA_TABLES')
})
t('§4.3 ★ 集合：文档 ★ == TABLE_LEDGER 里 mvp:true（双向）', () => {
  sameSet(ledgerMvp, D.docStar, 'TABLE_LEDGER 的 mvp 集合 vs 文档的 ★ 集合')
})
t('§4.3 逻辑表：文档 §4.3 == TABLE_LEDGER 里 logical:true（双向）', () => {
  sameSet(ledgerLogical, D.docTables, 'TABLE_LEDGER 的 logical 集合 vs 文档 §4.3 表名')
  eq(ledgerLogical.length, D.tier['逻辑模型目录'], '逻辑表数 vs §4.1 的逻辑目录口径')
})

/* ══════════════════════════ §4.4 时间字段语义 ══════════════════════════ */
section = '§4.4 时间字段'
console.log('\n── §4.4 时间字段语义')
t('§4.4 文档口径：衰减只由 created_at + last_reinforced_at 驱动', () => {
  sameSet(D.decayAxisFields, ['created_at', 'last_reinforced_at'], '参与衰减的字段（§5.3 表）')
})
t('§4.4 文档口径：生命周期锚点三字段', () => {
  sameSet(D.lifecycleAxisFields, ['created_at', 'last_reinforced_at', 'last_user_accessed_at'], '参与生命周期的字段（§5.3 表）')
})
t('§4.4 §5.7 lifecycle_anchor 公式字段 = 生命周期 ✅ 字段', () => {
  sameSet(D.anchorFields, D.lifecycleAxisFields, 'lifecycle_anchor(m) 的字段 vs 表里参与生命周期的字段')
})
t('§4.4 actor 四值双向一致', () => {
  sameSet([...C.ACTORS], D.actors, 'constants.ACTORS vs §4.4 actor 表')
  eq(D.actors.length, 4, '§4.4 actor 值个数')
})
t('§4.4 access_source 六值双向一致', () => {
  sameSet([...C.ACCESS_SOURCES], D.sources, 'constants.ACCESS_SOURCES vs §4.4 access_source 表')
  eq(D.sources.length, 6, '§4.4 access_source 值个数')
})
t('§4.4 合取规则：只有 actor=user 且 source ∈ 三值 才更新主动访问', () => {
  eq(D.userActor, 'user', '§4.4 合取句里的 actor')
  sameSet(D.userSources, ['explicit_query', 'user_detail_view', 'timeline_view'], '§4.4 合取句里的 source 集')
  sameSet([...C.USER_ACCESS_SOURCES], D.userSources, 'constants.USER_ACCESS_SOURCES vs §4.4 合取句')
})
t('§4.4 updatesUserAccess 逐格：4 actor × 6 source 全矩阵', () => {
  const wrong = []
  for (const a of D.actors) {
    for (const s of D.sources) {
      const want = a === D.userActor && D.userSources.includes(s)
      const got = C.updatesUserAccess(a, s)
      if (got !== want) wrong.push(`${a}/${s}: 实现=${got} 文档=${want}`)
    }
  }
  ok(wrong.length === 0, `矩阵不符：${wrong.join('；')}`)
})
t('§4.4 admin_view 即便 actor=admin 也不更新主动访问', () => {
  ok(C.updatesUserAccess('admin', 'admin_view') === false, 'admin_view 被记成了用户主动访问（文档明令禁止）')
})
t('§4.4 auto_recall / eval_replay 不更新主动访问', () => {
  ok(!C.updatesUserAccess('user', 'auto_recall'), 'auto_recall 被当成主动访问')
  ok(!C.updatesUserAccess('user', 'eval_replay'), 'eval_replay 被当成主动访问')
})
t('§4.4 access_log 的 CHECK 接受全部 actor/access_source 组合', () => {
  let i = 0
  for (const a of D.actors) {
    for (const s of D.sources) {
      const row = { memory_id: `x${(i += 1)}`, actor: a, access_source: s, at: '2026-01-01T00:00:00Z' }
      accepts(() => ins('access_log', row), `access_log actor=${a} source=${s}`)
    }
  }
})
t('§4.4 access_log 拒绝未登记的 actor / access_source', () => {
  rejects(() => ins('access_log', { actor: 'tool', access_source: 'auto_recall', at: '2026-01-01T00:00:00Z' }), 'access_log actor=tool')
  rejects(() => ins('access_log', { actor: 'user', access_source: 'dream', at: '2026-01-01T00:00:00Z' }), 'access_log access_source=dream')
})
t('§4.4 last_access_at 已废弃：decay.js 源码里不再出现该字段名（两轴行为已另行断言）', () => {
  const stripped = DECAY_SRC.replace(/last_user_accessed_at/g, 'UA').replace(/lastUserAccessedAt/g, 'UA')
  ok(!/last_access_at|lastAccessAt/.test(stripped), 'decay.js 仍在读已废弃的 last_access_at（§4.4 / §5.3 明令新代码不得读取）')
})

/* 文档口径表 → 行为：✅ 字段必须移动，❌ 字段必须毫无影响（两种拼写都测） */
const CAMEL = {
  created_at: 'createdAt',
  last_reinforced_at: 'lastReinforcedAt',
  last_recalled_at: 'lastRecalledAt',
  last_user_accessed_at: 'lastUserAccessedAt',
  last_access_at: 'lastAccessAt',
}
const applyField = (base, field, ms) => {
  const out = { ...base, [CAMEL[field]]: iso(ms) }
  out[field] = iso(ms) // 同时给 snake_case，确保"忽略该字段"的实现也测得到
  return out
}
const decayProbe = (mem) => C.reinforceMemory(mem, NOW).rStrength
const lifeProbe = (mem) => C.lifecycleState(mem, NOW)
{
  const baseDecayMem = { type: 'episodic', createdAt: iso(NOW - 40 * DAY), sStrength: 0, rStrength: 1 }
  const baseLifeMem = { status: 'active', createdAt: iso(NOW - 200 * DAY) } // 落在 (180, 270) 区间：只看"是否会沉睡"
  for (const field of D.decayAxisFields) {
    t(`§4.4 ${field}（衰减 ✅）确实参与衰减`, () => {
      const differ = decayProbe(baseDecayMem) !== decayProbe(applyField(baseDecayMem, field, NOW))
      ok(differ, `${field} 在文档里参与衰减，实现却忽略它`)
    })
  }
  for (const field of D.decayAxisFields) {
    t(`§4.4 ${field}（生命周期 ✅）确实推迟沉睡`, () => {
      eq(lifeProbe(applyField(baseLifeMem, field, NOW)), 'active', `${field} 在文档里参与生命周期，实现却仍判沉睡`)
    })
  }
  const notDecay = ['last_recalled_at', 'last_user_accessed_at']
  for (const field of notDecay) {
    t(`§4.4 ${field}（衰减 ❌）不得影响衰减结果`, () => {
      eq(decayProbe(applyField(baseDecayMem, field, NOW)), decayProbe(baseDecayMem), `${field} 影响了衰减（文档明确 ❌）`)
    })
  }
  t('§4.4 last_recalled_at（生命周期 ❌）不得延长寿命', () => {
    eq(lifeProbe(applyField(baseLifeMem, 'last_recalled_at', NOW)), 'dormant', 'last_recalled_at 让记忆续命（文档：自动召回不参与生命周期）')
  })
  t('§4.4 last_access_at（两轴都 ❌）既不影响衰减也不影响生命周期', () => {
    eq(decayProbe(applyField(baseDecayMem, 'last_access_at', NOW)), decayProbe(baseDecayMem), 'last_access_at 影响了衰减')
    eq(lifeProbe(applyField(baseLifeMem, 'last_access_at', NOW)), 'dormant', 'last_access_at 延长了生命周期')
  })
}

/* ══════════════════════════ §4.5 状态双轴 ══════════════════════════ */
section = '§4.5 状态双轴'
console.log('\n── §4.5 状态双轴')
t('§4.5 status 六值双向一致（含 candidate、不含 retracted）', () => {
  sameSet([...C.STATUS_VALUES], D.docStatus, 'constants.STATUS_VALUES vs §4.5 status 行')
  eq(D.docStatus.length, 6, '§4.5 status 取值个数')
  ok(!D.docStatus.includes('retracted'), '§4.5 status 不应有 retracted')
  ok(D.docStatus.includes('candidate'), '§4.5 status 应有 candidate')
})
t('§4.5 epistemic_status 六值双向一致（含 retracted）', () => {
  sameSet([...C.EPISTEMIC_VALUES], D.docEpistemic, 'constants.EPISTEMIC_VALUES vs §4.5 epistemic 行')
  eq(D.docEpistemic.length, 6, '§4.5 epistemic 取值个数')
  ok(D.docEpistemic.includes('retracted'), '§4.5 epistemic_status 应有 retracted')
})
t('§4.5 origin 五值双向一致（§4.2 + §5.4）', () => {
  sameSet([...C.ORIGIN_VALUES], D.docOrigin, 'constants.ORIGIN_VALUES vs §5.4 origin 行')
  eq(D.docOrigin.length, 5, '§5.4 origin 取值个数')
})
t('§4.5 memories.status 的 CHECK 接受文档六值', () => {
  for (const s of D.docStatus) accepts(() => ins('memories', memRow({ status: s })), `status=${s}`)
})
t('§4.5 memories.status 拒绝 retracted', () => {
  rejects(() => ins('memories', memRow({ status: 'retracted' })), "status='retracted'")
})
t('§4.5 memories.epistemic_status 接受 retracted', () => {
  accepts(() => ins('memories', memRow({ epistemic_status: 'retracted' })), "epistemic_status='retracted'")
})
t('§4.5 memories.epistemic_status 拒绝未登记值', () => {
  rejects(() => ins('memories', memRow({ epistemic_status: 'believed' })), "epistemic_status='believed'")
})
t('§4.5 / §4.2 memories.memory_type CHECK 双向（7 类，不多不少）', () => {
  const docTypes = Object.keys(D.docH) // §5.3 半衰期表逐行给出 7 类
  sameSet([...C.MEMORY_TYPES], docTypes, 'constants.MEMORY_TYPES vs §5.3 半衰期表')
  for (const ty of docTypes) accepts(() => ins('memories', memRow({ memory_type: ty })), `memory_type=${ty}`)
  rejects(() => ins('memories', memRow({ memory_type: 'dream' })), "memory_type='dream'")
})
t('§4.2 sensitivity / cloud_policy 取值域双向（§10.1 行）', () => {
  sameSet([...C.SENSITIVITY_VALUES], D.docSensitivity, 'constants.SENSITIVITY_VALUES vs §10.1')
  sameSet([...C.CLOUD_POLICY_VALUES], D.docCloud, 'constants.CLOUD_POLICY_VALUES vs §10.1')
})
t('§5.2 同 content_hash 必须是可插入（语义是合并，不是唯一约束）', () => {
  accepts(() => ins('memories', memRow({ content_hash: 'h-same' })), 'content_hash 第一行')
  accepts(() => ins('memories', memRow({ content_hash: 'h-same' })), 'content_hash 重复行（若 UNIQUE 则违反 §5.2 合并语义）')
})
t('§5.2 数据库不变量：同 content_hash 合并后库里只剩一行，且 access_count 相加', () => {
  // 与 batch2-strength 的 API 级断言不同层：那边测"返回 action==='merge'"，这里测"库里最终只有一行"
  const gist = 'zzz_probe_hash_merge'
  const hash = M.contentHashOf(gist)
  accepts(() => ins('memories', memRow({ gist, content: gist, content_hash: hash, access_count: 3, status: 'active' })), '预置同 hash 行')
  eq(db.prepare('SELECT count(*) AS n FROM memories WHERE content_hash = ?').get(hash).n, 1, '预置行数')
  M.dedupeOrMerge(db, { gist, content: gist, content_hash: hash, access_count: 5 })
  const activeRows = db.prepare("SELECT count(*) AS n FROM memories WHERE content_hash = ? AND status = 'active'").get(hash).n
  const allRows = db.prepare('SELECT count(*) AS n FROM memories WHERE content_hash = ?').get(hash).n
  eq(activeRows, 1, 'active 行数（合并不得插第二条）')
  eq(allRows, 1, '该 hash 的总行数（合并不得插第二条）')
  const row = db.prepare("SELECT access_count FROM memories WHERE content_hash = ? AND status = 'active'").get(hash)
  eq(Number(row.access_count), 8, 'access_count 应相加（3+5），而不是取大')
})
t('§5.2 同 fact_key 必须可并存（旧行 superseded 不删 + 新行 active）', () => {
  accepts(() => ins('memories', memRow({ fact_key: 'k', value: 'v1', status: 'superseded' })), '同 fact_key 旧行')
  accepts(() => ins('memories', memRow({ fact_key: 'k', value: 'v2', status: 'active' })), '同 fact_key 新行')
})

/* ══════════════════════════ §5.1 显著性 ══════════════════════════ */
section = '§5.1 显著性'
console.log('\n── §5.1 显著性五系数与门限')
t('§5.1 五系数双向一致且和为 1（sal ∈ [0,1] 的前提）', () => {
  sameSet(Object.keys(C.SALIENCE_WEIGHTS), Object.keys(D.docWeights), '常量键 vs §5.1 公式里的系数名')
  for (const [k, v] of Object.entries(D.docWeights)) close(C.SALIENCE_WEIGHTS[k], v, 1e-12, `权重 ${k}`)
  const sum = Object.values(D.docWeights).reduce((a, b) => a + b, 0)
  close(sum, 1, 1e-12, '五系数之和')
})
t('§5.1 salience 用满五项（全 1 → 1.0）', () => {
  close(C.salience({ novelty: 1, affect: 1, goal: 1, self: 1, social: 1 }), 1, 1e-12, 'sal(1,1,1,1,1)')
})
t('§5.1 salience 逐项加权（含 0.10·social 这一项）', () => {
  for (const [k, w] of Object.entries(D.docWeights)) {
    const arg = { novelty: 0, affect: 0, goal: 0, self: 0, social: 0, [k]: 1 }
    close(C.salience(arg), w, 1e-12, `只给 ${k}=1 时的 sal`)
  }
})
t('§5.1 门限参数 = 0.45（§11 memory.gate）', () => {
  eq(D.gateThreshold, 0.45, '§5.1 阈值解析值（§11 也是 .45）')
  close(getParam('memory.gate').threshold, D.gateThreshold, 1e-12, 'memory.gate.threshold')
})
t('§5.1 含等号：sal 恰为 0.45 时通过', () => {
  // 0.30·1 + 0.25·0.6 = 0.45（浮点上是 0.44999999999999996，正好考"含等号"）
  close(C.salience({ novelty: 1, affect: 0.6 }), 0.45, 1e-12, '边界 sal')
  ok(C.passesGate({ novelty: 1, affect: 0.6 }) === true, 'sal=0.45 未通过显著性门（§5.1/§11 明确含等号）')
})
t('§5.1 略低于 0.45 不通过（防"恒真"）', () => {
  ok(C.passesGate({ novelty: 1, affect: 0.5999 }) === false, 'sal<0.45 也通过了门')
})
t('§5.1 门限读运行期参数（改参数立刻生效）', () => {
  const before = C.passesGate({ novelty: 1, affect: 0.5999 })
  const g = getParam('memory.gate')
  try {
    setParam('memory.gate', { ...g, threshold: 0.44 })
    ok(C.passesGate({ novelty: 1, affect: 0.5999 }) === true, '改 memory.gate.threshold 后判定未跟随（§11 唯一真源要求）')
  } finally {
    setParam('memory.gate', g)
  }
  eq(C.passesGate({ novelty: 1, affect: 0.5999 }), before, '恢复门限后判定')
})
t('§5.1 门限参数键集不多不少（§11 只登记 threshold/dailyQuota/软/2×）', () => {
  const keys = Object.keys(getParam('memory.gate'))
  sameSet(keys, ['threshold', 'dailyQuota', 'quotaSoft', 'alertRatio'], 'memory.gate 的键集')
  close(getParam('memory.gate').dailyQuota, 60, 0, 'memory.gate.dailyQuota（§11）')
  close(getParam('memory.gate').alertRatio, 2, 0, 'memory.gate.alertRatio（§11 超 2× 告警）')
})

/* ══════════════════════════ §5.3 衰减 / 强化 ══════════════════════════ */
section = '§5.3 衰减与强化'
console.log('\n── §5.3 衰减 / 强化公式')
t('§5.3 公式参数与文档一致（alpha/gain/spacingScale/rFloor/reviewDiscount）', () => {
  const d = getParam('memory.decay')
  close(d.alpha, D.alpha, 1e-12, 'memory.decay.alpha')
  close(d.rFloor, D.rFloor, 1e-12, 'memory.decay.rFloor')
  close(d.reviewDiscount, D.reviewDiscount, 1e-12, 'memory.decay.reviewDiscount')
  close(C.REINFORCE_GAIN, D.gain, 1e-12, 'ΔR 的 gain(0.45)')
  close(C.SPACING_SCALE, D.spacingScale, 1e-12, 'spacing 的分母(3)')
  close(C.HIGH_AROUSAL, D.highArousal, 1e-12, '高唤醒门(0.7)')
})
t('§5.3 半衰期：H 天后强度恰为 R_0/2（τ 由 H/ln2 换算，不是直接用 H）', () => {
  for (const [type, H] of Object.entries(D.docH)) {
    if (H === Infinity) continue
    close(C.decayFactor({ type, r0: 1, sStrength: 0, days: H }), 0.5, 1e-9, `${type} 衰减 ${H} 天`)
  }
})
t('§5.3 τ_eff = (H/ln2)·(1+0.6·ln(1+S))（S=3 独立重算）', () => {
  for (const type of ['episodic', 'semantic']) {
    const want = expectDecay({ H: D.docH[type], r0: 1, S: 3, days: 10 })
    close(C.decayFactor({ type, r0: 1, sStrength: 3, days: 10 }), want, 1e-12, `${type} S=3/10 天`)
  }
})
t('§5.3 R_0 与 t=0 恒等；地板 0.02 生效', () => {
  close(C.decayFactor({ type: 'episodic', r0: 0.7, sStrength: 5, days: 0 }), 0.7, 1e-12, 't=0')
  close(C.decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days: 100000 }), D.rFloor, 1e-12, '超长衰减的地板')
})
t('§5.3 衰减严格单调递减且不低于地板', () => {
  const at = (days) => C.decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days })
  ok(at(0) > at(10) && at(10) > at(100) && at(100) > at(1000), `不单调：${at(0)} / ${at(10)} / ${at(100)} / ${at(1000)}`)
  ok(at(100000) >= D.rFloor, '结果低于地板')
})
t('§5.3 spacing = min(1, ln(1+相隔天数)/3)', () => {
  const mk = (days) => ({
    type: 'episodic',
    createdAt: iso(NOW - days * DAY),
    sStrength: 0,
    rStrength: 0.5,
  })
  close(C.reinforceMemory(mk(1), NOW).spacing, Math.log1p(1) / D.spacingScale, 1e-12, '相隔 1 天的 spacing')
  close(C.reinforceMemory(mk(0), NOW).spacing, 0, 1e-12, '相隔 0 天的 spacing')
  close(C.reinforceMemory(mk(30), NOW).spacing, 1, 1e-12, '相隔 30 天的 spacing（封顶 1）')
})
t('§5.3 ΔR = 0.45·(1−R)·(1+spacing)/sqrt(1+S)·reviewDiscount（独立重算）', () => {
  const days = 10
  const mem = { type: 'episodic', createdAt: iso(NOW - days * DAY), sStrength: 0, rStrength: 1 }
  const got = C.reinforceMemory(mem, NOW)
  const want = expectReinforce({ H: D.docH.episodic, S: 0, r0: 1, days, first: true })
  close(got.decayedFrom, want.current, 1e-12, '第 1 步：先按锚点算当前强度')
  close(got.spacing, want.spacing, 1e-12, 'spacing')
  close(got.delta, want.delta, 1e-12, 'ΔR')
  close(got.rStrength, want.next, 1e-12, '强化后强度')
  eq(got.lastReinforcedAt, iso(NOW), 'last_reinforced_at = 现在')
})
t('§5.3 强化四步：第 3 步把强化后值当新 R_0、第 4 步不重复衰减', () => {
  const days = 11
  const mem = { type: 'episodic', createdAt: iso(NOW - 40 * DAY), sStrength: 0, rStrength: 1 }
  const r1 = C.reinforceMemory({ ...mem, lastReinforcedAt: iso(NOW - days * DAY) }, NOW)
  const r2 = C.reinforceMemory({ ...mem, ...r1, lastReinforcedAt: r1.lastReinforcedAt }, NOW) // 同一时刻再强化
  close(r2.decayedFrom, r1.rStrength, 1e-12, '同一时刻再强化的起点（若从 created_at 重算就是双重衰减）')
  close(r2.spacing, 0, 1e-12, '同一时刻再强化的 spacing')
  ok(r2.rStrength > r1.rStrength, '第二次强化没有抬升')
})
t('§5.3 S 增量三档：首次 +1 / 成功提取 +0.5 / 高唤醒 +2（arousal ≥0.7 含等号）', () => {
  const base = { type: 'episodic', createdAt: iso(NOW - 20 * DAY), sStrength: 4, rStrength: 0.5 }
  eq(C.reinforceMemory({ ...base }, NOW).sBump, D.sBumps.first, '首次强化（无 last_reinforced_at）')
  eq(C.reinforceMemory({ ...base, lastReinforcedAt: iso(NOW - 5 * DAY) }, NOW).sBump, D.sBumps.retrieve, '成功提取')
  eq(C.reinforceMemory({ ...base, lastReinforcedAt: iso(NOW - 5 * DAY) }, NOW, { arousal: D.highArousal }).sBump, D.sBumps.high, `arousal=${D.highArousal}（含等号）`)
  eq(C.reinforceMemory({ ...base, lastReinforcedAt: iso(NOW - 5 * DAY) }, NOW, { arousal: D.highArousal - 0.01 }).sBump, D.sBumps.retrieve, 'arousal 略低于门限')
})
t('§5.3 首次强化的判据是"从未强化"而不是"同一天/同秒"', () => {
  const mem = { type: 'episodic', createdAt: iso(NOW - 300 * DAY), sStrength: 2, rStrength: 0.4 }
  eq(C.reinforceMemory(mem, NOW).isFirst, true, '从未强化却不算首次')
  const again = C.reinforceMemory({ ...mem, lastReinforcedAt: iso(NOW) }, NOW)
  eq(again.isFirst, false, '已有 last_reinforced_at 却算首次')
})
t('§5.3 强化不得把 R 推到 1 以上', () => {
  const r = C.reinforceMemory({ type: 'episodic', createdAt: iso(NOW - 1 * DAY), sStrength: 0.01, rStrength: 0.999 } , NOW)
  ok(typeof r.rStrength === 'number' && r.rStrength <= 1, `强化后 R=${r.rStrength} 越界`)
  ok(r.rStrength >= D.rFloor, `强化后 R=${r.rStrength} 低于地板`)
})

/* ══════════════════════════ §5.3.2 H→τ / ∞ / 回退 ══════════════════════════ */
section = '§5.3.2 H→τ'
console.log('\n── §5.3.2 H→τ 换算 / ∞ 分支 / 未登记回退')
t('§5.3.2 τ = H/ln2（与文档 τ 列一致，容差 1 天）', () => {
  for (const [type, H] of Object.entries(D.docH)) {
    const tauImpl = C.halfLifeToTau(type)
    if (H === Infinity) {
      eq(tauImpl, Infinity, `${type} 的 τ 应为 ∞`)
      continue
    }
    close(tauImpl, D.docTau[type], 1, `${type} 的 τ（文档 ${D.docTau[type]}）`)
    close(tauImpl, H / LN2, 1e-9, `${type} 的 τ = H/ln2`)
  }
})
t('§5.3.2 memory.half_life 参数 = 文档 H 表（7 类，双向）', () => {
  const p = getParam('memory.half_life')
  sameSet(Object.keys(p), Object.keys(D.docH), 'memory.half_life 的键 vs §5.3 表')
  for (const [type, H] of Object.entries(D.docH)) eq(p[type], H, `half_life.${type}`)
  for (const [type, H] of Object.entries(D.docH)) eq(C.HALF_LIFE_DAYS[type], H, `constants.HALF_LIFE_DAYS.${type}`)
})
t('§5.3.2 ∞ 分支：identity / prospective 不衰减，且结果不是 NaN（走分支而非浮点 ∞）', () => {
  for (const type of D.noDecayProse) {
    const r = C.decayFactor({ type, r0: 0.63, sStrength: 7, days: 1e6 })
    eq(r, 0.63, `${type} 应恒为 R_0`)
    ok(Number.isFinite(r), `${type} 出现 NaN/Infinity`)
    eq(C.isNonDecaying(type), true, `${type} 应判为非衰减`)
  }
})
t('§5.3.2 pinned=true 一律不衰减（即便 episodic）', () => {
  eq(C.decayFactor({ type: 'episodic', r0: 0.42, sStrength: 0, days: 999, pinned: true }), 0.42, 'pinned 仍衰减')
  eq(C.isNonDecaying('episodic', { pinned: true }), true, 'pinned 未判为非衰减')
})
t('§5.3.2 未登记类型回退 semantic 并告警（不抛错）', () => {
  const res = C.resolveHalfLife('unknown_type')
  eq(res.H, D.docH[D.fallbackType], `回退 H 应取 ${D.fallbackType}`)
  eq(res.fallback, true, '回退标记')
  ok(typeof res.warning === 'string' && res.warning.length > 0, '回退没有告警（§5.3.2 要求在诊断里告警）')
  close(C.decayFactor({ type: 'unknown_type', r0: 1, sStrength: 0, days: 277 }), 0.5, 1e-9, '未登记类型 277 天（应等同 semantic）')
})
t('§4.2 每条记录自己的 H：half_life_days 优先于参数，NULL 才查参数', () => {
  eq(halfLifeOf('episodic', null).source, 'param', 'NULL 时应查参数')
  eq(halfLifeOf('episodic', null).H, D.docH.episodic, 'NULL 时应取参数 H')
  const rec = halfLifeOf('episodic', 100)
  eq(rec.H, 100, '记录自己的 H 未生效')
  eq(rec.source, 'record', '来源应标 record')
  close(decayWithWarning({ type: 'episodic', r0: 1, sStrength: 0, days: 100, halfLifeDays: 100 }).r, 0.5, 1e-9, '按记录 H=100 衰减 100 天')
})
t('§4.2 / §5.3.2 未登记类型的诊断告警能从主衰减路径取到', () => {
  const res = decayWithWarning({ type: 'nope', r0: 1, sStrength: 0, days: 1 })
  ok(typeof res.warning === 'string' && res.warning.length > 0, '主衰减路径丢弃了回退告警')
})

/* ══════════════════════════ §5.6.3 三档精度 ══════════════════════════ */
section = '§5.6.3 三档精度'
console.log('\n── §5.6.3 三档精度与详情卡')
t('§5.6.3 PRECISION 七项双向一致', () => {
  sameSet(Object.keys(C.PRECISION), Object.keys(D.docPrec), 'constants.PRECISION 的键 vs §5.6.3 表')
  for (const [k, v] of Object.entries(D.docPrec)) close(C.PRECISION[k], v, 0, `PRECISION.${k}`)
})
t('§5.6.3 gist 字数区间非退化（min < max）', () => {
  ok(C.PRECISION.gistMinChars < C.PRECISION.gistMaxChars, 'gist 区间退化')
  ok(C.PRECISION.gistMaxChars < C.PRECISION.detailMaxChars, 'detail 上限不大于 gist 上限（降档顺序无意义）')
  ok(C.PRECISION.quoteMaxChars < C.PRECISION.detailMaxChars, 'quote 上限不小于 detail 上限（§5.6.3：≤120 vs ≤150）')
})
t('§5.6.3 详情卡 80–150 字 / 有效期 7 天双向一致', () => {
  sameSet(Object.keys(C.DAILY_CARD), Object.keys(D.docCard), 'constants.DAILY_CARD 的键 vs §5.6.3 详情卡')
  for (const [k, v] of Object.entries(D.docCard)) close(C.DAILY_CARD[k], v, 0, `DAILY_CARD.${k}`)
})

/* ══════════════════════════ §5.7 生命周期 ══════════════════════════ */
section = '§5.7 生命周期'
console.log('\n── §5.7 生命周期与归档')
t('§5.7 参数 180 / 90 / 恢复 ≤3 与文档一致（键集不多不少）', () => {
  const p = getParam('memory.lifecycle')
  sameSet(Object.keys(p), ['dormantAfterDays', 'archiveAfterDays', 'restoreMaxItems'], 'memory.lifecycle 的键集')
  close(p.dormantAfterDays, D.dormantDays, 0, 'active→dormant 天数')
  close(p.archiveAfterDays, D.archiveDays, 0, 'dormant→archived 天数')
  close(p.restoreMaxItems, D.restoreMax, 0, '恢复条数上限')
})
t('§5.7 废弃阈值不得残留在参数里（archiveBelow / dormantBelow）', () => {
  const dump = JSON.stringify(getAllParams())
  ok(!/archiveBelow|dormantBelow/.test(dump), '参数里仍有已废弃的 archiveBelow/dormantBelow')
})
t('§5.7 active→dormant 含等号：179 天仍 active，180 天转 dormant', () => {
  eq(C.lifecycleState({ status: 'active', createdAt: iso(NOW - 179 * DAY) }, NOW), 'active', '179 天')
  eq(C.lifecycleState({ status: 'active', createdAt: iso(NOW - D.dormantDays * DAY) }, NOW), 'dormant', `${D.dormantDays} 天（含等号）`)
})
t('§5.7 dormant→archived 自"进入 dormant"起算 ≥90 天（89/90 两侧）', () => {
  eq(C.lifecycleState({ status: 'dormant', createdAt: iso(NOW - 400 * DAY), dormantSince: iso(NOW - 89 * DAY) }, NOW), 'dormant', '进入 dormant 89 天')
  eq(C.lifecycleState({ status: 'dormant', createdAt: iso(NOW - 400 * DAY), dormantSince: iso(NOW - D.archiveDays * DAY) }, NOW), 'archived', `进入 dormant ${D.archiveDays} 天（含等号）`)
})
t('§5.7 archived 只能显式恢复：再新的用户访问也不回 active', () => {
  const mem = { status: 'archived', createdAt: iso(NOW - 500 * DAY), lastUserAccessedAt: iso(NOW - DAY), lastReinforcedAt: iso(NOW - DAY) }
  eq(C.lifecycleState(mem, NOW), 'archived', 'archived 被访问"复活"了（违反 §5.7 显式恢复）')
})
t('§5.7 superseded 不走 dormant/archived，保持独立分支', () => {
  eq(C.lifecycleState({ status: 'superseded', createdAt: iso(NOW - 500 * DAY) }, NOW), 'superseded', 'superseded 被时间推进改写了')
})
t('§5.7 生命周期锚点 = max(created_at, last_user_accessed_at, last_reinforced_at)', () => {
  const c = NOW - 300 * DAY
  const r = NOW - 10 * DAY
  eq(C.lifecycleAnchorMs({ createdAt: iso(c), lastReinforcedAt: iso(r), lastUserAccessedAt: iso(NOW - 50 * DAY) }), r, '取最大者')
  eq(C.lifecycleAnchorMs({ createdAt: iso(c) }), c, '三者皆空时以 created_at 起算（§5.7 明确）')
  eq(C.lifecycleState({ status: 'active', createdAt: iso(NOW - 300 * DAY), lastReinforcedAt: iso(NOW - 10 * DAY) }, NOW), 'active', '强化后应重新计时')
  eq(C.lifecycleState({ status: 'active', createdAt: iso(NOW - 300 * DAY), lastUserAccessedAt: iso(NOW - 10 * DAY) }, NOW), 'active', '用户查看后应重新计时')
})
t('§5.7 生命周期不看强度（memory_strength 不再触发转换）', () => {
  eq(C.lifecycleState({ status: 'active', createdAt: iso(NOW - DAY), rStrength: 0.001 }, NOW), 'active', '强度极低却被判沉睡（§5.7 已废弃强度阈值）')
  eq(C.lifecycleState({ status: 'active', createdAt: iso(NOW - 400 * DAY), rStrength: 0.999 }, NOW) === 'active', false, '强度高却被判永不沉睡')
})
t('§5.7 candidate 不参与生命周期推进（§10.3 未回执写入）', () => {
  eq(C.lifecycleState({ status: 'candidate', createdAt: iso(NOW - 400 * DAY) }, NOW), 'candidate', 'candidate 被时间推进成别的状态')
})

t('§5.7 dormant 没有 dormant_since 时必须一直保持 dormant（269 / 270 / 400 天都不得归档）', () => {
  for (const d of [200, 269, 270, 400]) {
    eq(C.lifecycleState({ status: 'dormant', createdAt: iso(NOW - d * DAY) }, NOW), 'dormant', `dormant + ${d} 天 + 无起点（不得因年龄大就归档）`)
  }
})
t('§5.7 有 dormant_since 的 89 / 90 / 91 天边界（90 起算，含等号）', () => {
  const mk = (d) => ({ status: 'dormant', createdAt: iso(NOW - 400 * DAY), dormantSince: iso(NOW - d * DAY) })
  eq(C.lifecycleState(mk(89), NOW), 'dormant', '89 天')
  eq(C.lifecycleState(mk(D.archiveDays - 1), NOW), 'dormant', `${D.archiveDays - 1} 天`)
  eq(C.lifecycleState(mk(D.archiveDays), NOW), 'archived', `${D.archiveDays} 天（含等号）`)
  eq(C.lifecycleState(mk(D.archiveDays + 1), NOW), 'archived', `${D.archiveDays + 1} 天`)
})
t('§5.7 active / 未给 status 在 269 / 270 / 271 天处的整点判定（270 含等号 → archived）', () => {
  for (const st of ['active', undefined]) {
    const mk = (d) => ({ ...(st ? { status: st } : {}), createdAt: iso(NOW - d * DAY) })
    eq(C.lifecycleState(mk(269), NOW), 'dormant', `${st || '未给 status'} 269 天`)
    eq(C.lifecycleState(mk(270), NOW), 'archived', `${st || '未给 status'} 270 天（含等号，改成 > 即红）`)
    eq(C.lifecycleState(mk(271), NOW), 'archived', `${st || '未给 status'} 271 天`)
  }
})

/* ── §5.7 的**作业层**（真写库）与上面的纯函数层成对：只测纯函数会放过"计龄改用 created_at"这类变异 ── */
const db2 = new DatabaseSync(':memory:')
db2.exec(SQL)
const ins2 = (row) => db2.exec(`INSERT INTO memories (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map((k) => q(row[k])).join(',')})`)
const lcRow = (over) => ({ id: `lc${(seq += 1)}`, memory_type: 'episodic', gist: 'g', created_at: iso(NOW - 400 * DAY), ...over })
const lcRead = (id) => db2.prepare('SELECT status, dormant_since FROM memories WHERE id = ?').get(id)

t('§5.7 作业：active 龄 ≥180 天 → dormant，且**写入 dormant_since ≈ now**（防不写起点）', () => {
  const id = `lc-active-${(seq += 1)}`
  ins2(lcRow({ id, status: 'active', created_at: iso(NOW - 400 * DAY) }))
  const res = EV.applyLifecycle(db2, NOW)
  ok(res.toDormant.includes(id), '该行没被迁到 dormant')
  const row = lcRead(id)
  eq(row.status, 'dormant', 'status 未变')
  ok(row.dormant_since, 'dormant_since 没写入（起点缺失会让后面的 90 天永远算不出来）')
  eq(row.dormant_since, iso(NOW), 'dormant_since 应等于本次作业时间')
})
t('§5.7 作业：dormant + dormant_since 10 天前 → 仍 dormant（改用 created_at 计龄就会误归档）', () => {
  const id = `lc-young-${(seq += 1)}`
  ins2(lcRow({ id, status: 'dormant', created_at: iso(NOW - 500 * DAY), dormant_since: iso(NOW - 10 * DAY) }))
  EV.applyLifecycle(db2, NOW)
  eq(lcRead(id).status, 'dormant', '被误归档了（计龄起点不是 dormant_since）')
})
t('§5.7 作业：dormant + dormant_since 恰 90 天前 → archived（含等号，改成 > 即红）', () => {
  const id = `lc-90-${(seq += 1)}`
  ins2(lcRow({ id, status: 'dormant', created_at: iso(NOW - 500 * DAY), dormant_since: iso(NOW - D.archiveDays * DAY) }))
  const res = EV.applyLifecycle(db2, NOW)
  ok(res.toArchived.includes(id), '整 90 天没被归档（含等号被改成 > ）')
  eq(lcRead(id).status, 'archived', 'status 未变')
})
t('§5.7 作业：dormant 但 dormant_since 为 NULL → 不推进（起点未知不许凭空归档）', () => {
  const id = `lc-null-${(seq += 1)}`
  ins2(lcRow({ id, status: 'dormant', created_at: iso(NOW - 500 * DAY) }))
  eq(lcRead(id).dormant_since, null, '夹具应无 dormant_since')
  EV.applyLifecycle(db2, NOW)
  eq(lcRead(id).status, 'dormant', '无起点却被归档了')
})
t('§5.7 作业：每次状态迁移都写 memory_events（kind=status，payload 含 from/to）', () => {
  const id = `lc-ev-${(seq += 1)}`
  ins2(lcRow({ id, status: 'active', created_at: iso(NOW - 400 * DAY) }))
  EV.applyLifecycle(db2, NOW)
  const evs = db2.prepare("SELECT kind, payload, at FROM memory_events WHERE memory_id = ? AND kind = 'status'").all(id)
  eq(evs.length, 1, 'status 事件条数')
  const payload = JSON.parse(evs[0].payload)
  eq([payload.from, payload.to], ['active', 'dormant'], 'payload 的 from/to')
  eq(evs[0].at, iso(NOW), '事件时间应为本次作业时间')
})

/* §5.3 行为后果三条（doc:434「必须观察到，否则是 bug」）——落成对 reinforceMemory 的数值断言 */
const deltaAt = (days, sStrength = 0, r0 = 0.5) => {
  const mem = { type: 'episodic', createdAt: iso(NOW - days * DAY), sStrength, rStrength: r0 }
  return C.reinforceMemory(mem, NOW).delta
}
t('§5.3 行为后果①：刚说过的再问几乎不涨（ΔR(0) ≤ ΔR(30 天)×0.5）', () => {
  const g0 = deltaAt(0)
  const g30 = deltaAt(30)
  ok(g0 > 0, `ΔR(0)=${g0}，夹具可能失效`)
  ok(g0 <= g30 * 0.5, `ΔR(0)=${g0.toFixed(4)} vs ΔR(30)=${g30.toFixed(4)}：涨幅比 ${(g0 / g30).toFixed(2)} 不算"几乎不涨"（间隔增益没生效？）`)
})
t('§5.3 行为后果②：隔得越久抬得越狠（0 < 1 < 7 < 30 天）', () => {
  const seq = [0, 1, 7, 30].map((d) => deltaAt(d))
  for (let i = 1; i < seq.length; i += 1) {
    ok(seq[i] > seq[i - 1], `第 ${[0, 1, 7, 30][i]} 天的 ΔR(${seq[i].toFixed(4)}) 没有大于前一天(${seq[i - 1].toFixed(4)})`)
  }
})
t('§5.3 行为后果③：S 大的条目抬升慢（ΔR 随 S 严格递减）', () => {
  const seq = [0, 3, 10].map((s) => deltaAt(30, s))
  for (let i = 1; i < seq.length; i += 1) {
    ok(seq[i] < seq[i - 1], `S=${[0, 3, 10][i]} 的 ΔR(${seq[i].toFixed(4)}) 没有小于 S=${[0, 3, 10][i - 1]}(${seq[i - 1].toFixed(4)})`)
  }
})

/* ══════════════════════════ §7.5 重建协议：10 步必须有执行体 ══════════════════════════ */
section = '§7.5 重建执行体'
console.log('\n── §7.5 重建协议：10 步每一步都要真的做了事（不是回名字）')
const rebuildDb = () => {
  const x = new DatabaseSync(':memory:')
  x.exec(SQL)
  x.prepare('INSERT INTO constitution (id, text, version, updated_at) VALUES (?,?,?,?)').run('c1', '宪法正文', 7, iso(NOW))
  return x
}

t('§7.5 rebuild①：10 步顺序必须与 REBUILD_STEPS 逐项一致', () => {
  const r = DLM.runRebuild(rebuildDb(), { at: iso(NOW) })
  eq(r.steps.map((s) => s.step), [...DLM.REBUILD_STEPS], '步骤序列')
  eq(r.steps.length, 10, '步数')
})
t('§7.5 rebuild②：每一步都必须 ok===true 且 detail 非空', () => {
  const r = DLM.runRebuild(rebuildDb(), { at: iso(NOW) })
  const bad = r.steps.filter((s) => s.ok !== true || !s.detail || !String(s.detail).trim())
  ok(bad.length === 0, `这些步没成功或没写 detail：${bad.map((s) => s.step).join(',')}`)
})
t('§7.5 rebuild③：detail **不得**是该步的 key 或中文名（"只有名字"的伪装；两种都要拦）', () => {
  const r = DLM.runRebuild(rebuildDb(), { at: iso(NOW) })
  const bad = []
  r.steps.forEach((s, i) => {
    const d = String(s.detail).trim()
    if (d === s.step) bad.push(`${s.step}: detail 就是 key`)
    if (d === DLM.REBUILD_STEP_LABELS[i]) bad.push(`${s.step}: detail 就是中文名`)
    if (d.length < 6) bad.push(`${s.step}: detail 太短（${d}）`)
  })
  ok(bad.length === 0, bad.join('；'))
})
t('§7.5 rebuild④：建快照那一步必须真的落库（snapshotId 在 context_snapshots 里存在）', () => {
  const dbx = rebuildDb()
  const r = DLM.runRebuild(dbx, { at: iso(NOW) })
  ok(r.snapshotId, 'runRebuild 没返回 snapshotId')
  const row = dbx.prepare('SELECT 1 AS x FROM context_snapshots WHERE snapshot_id = ?').get(r.snapshotId)
  ok(row, `context_snapshots 里没有 ${r.snapshotId} —— "建快照"是空转`)
})
t('§7.5 rebuild⑤：一致性检查必须复用 §7.5 的 10 项自检（编号完全一致）', () => {
  const r = DLM.runRebuild(rebuildDb(), { at: iso(NOW) })
  eq(r.checks.length, 10, '自检项数')
  eq(r.checks.map((c) => c.no), ASM.SELF_CHECKS.map((c) => c.no), '自检编号序列')
  eq(r.constitutionVersion, 7, '读宪法必须读到真实版本号')
})

/* ══════════════════════════ §5.3 P0-1：衰减时间基准 ══════════════════════════ */
section = '§5.3 衰减基准（P0-1）'
console.log('\n── §5.3 P0-1：t_decay = max(created_at, last_reinforced_at)，访问时间不得推迟衰减')
const p0Base = (over = {}) => ({
  id: 'p0m', memory_type: 'episodic', created_at: iso(NOW - 40 * DAY), r_strength: 0.7, s_strength: 0, ...over,
})

t('§5.3 P0-1①：memories 有 last_recalled_at 字段（自动召回的记录位，与用户查看分开）', () => {
  ok(memCols.includes('last_recalled_at'), 'memories 缺 last_recalled_at 列')
  ok(memCols.includes('last_user_accessed_at'), 'memories 缺 last_user_accessed_at 列')
})
t('§5.3 P0-1②：系统自动召回**不得**更新 last_user_accessed_at', () => {
  eq(DECAY.updatesUserAccess('system', 'auto_recall'), false, '系统召回是否算"用户查看"')
  eq(DECAY.updatesUserAccess('system', 'explicit_query'), false, '系统查询是否算"用户查看"')
})
t('§5.3 P0-1③：自动召回前后 decayAnchorMs **不变**', () => {
  const a = p0Base()
  const before = DECAY.decayAnchorMs(a)
  const after = DECAY.decayAnchorMs({ ...a, last_recalled_at: iso(NOW) })
  eq(after, before, '自动召回改变了衰减起点（会被"系统反复召回"永久保鲜）')
})
t('§5.3 P0-1④：用户主动查看**可以**更新 last_user_accessed_at', () => {
  eq(DECAY.updatesUserAccess('user', 'explicit_query'), true, '用户主动查看')
})
t('§5.3 P0-1⑤：用户主动查看也**不**改变 decayAnchorMs（最容易误以为"至少用户查看该延缓"）', () => {
  const a = p0Base()
  const before = DECAY.decayAnchorMs(a)
  const after = DECAY.decayAnchorMs({ ...a, last_user_accessed_at: iso(NOW) })
  eq(after, before, '用户查看改变了衰减起点')
  eq(DECAY.USER_ACCESS_EXTENDS_DECAY, false, '第一版 USER_ACCESS_EXTENDS_DECAY 必须固定 false')
})
t('§5.3 P0-1⑥：有效强化（last_reinforced_at）后 decayAnchorMs 随之变', () => {
  const a = p0Base()
  const reinforcedAt = iso(NOW - 5 * DAY)
  eq(DECAY.decayAnchorMs({ ...a, last_reinforced_at: reinforcedAt }), NOW - 5 * DAY, '强化后锚点应为 last_reinforced_at')
  ok(DECAY.decayAnchorMs({ ...a, last_reinforced_at: reinforcedAt }) > DECAY.decayAnchorMs(a), '强化后锚点应变新')
  eq(DECAY.decayDaysAt({ ...a, last_reinforced_at: reinforcedAt }, NOW), 5, '强化后已用天数应为 5')
})
t('§5.3 P0-1⑦：重复自动召回不得让强度永久保持（每次都把 last_recalled_at 设为 now，强度仍随时间下降）', () => {
  const keepFresh = (t) => ({ ...p0Base(), last_recalled_at: iso(t) })
  const s0 = DECAY.strengthAtT(keepFresh(NOW), NOW)
  const s1 = DECAY.strengthAtT(keepFresh(NOW + 60 * DAY), NOW + 60 * DAY)
  ok(s1 < s0, `60 天后强度没有下降：${s0.toFixed(4)} → ${s1.toFixed(4)}`)
})
t('§5.3/§5.7 两轴分离：同一夹具下 decayAnchorMs 与 lifecycleAnchorMs 必须给出**不同**的值', () => {
  const a = p0Base({ last_user_accessed_at: iso(NOW - 1 * DAY) })
  eq(DECAY.decayAnchorMs(a), NOW - 40 * DAY, '衰减锚点应取 created_at（40 天前）')
  eq(DECAY.lifecycleAnchorMs(a), NOW - 1 * DAY, '生命周期锚点应取 last_user_accessed_at（1 天前）')
  ok(DECAY.decayAnchorMs(a) !== DECAY.lifecycleAnchorMs(a), '两轴没分开：衰减与生命周期用了同一个时间基准')
})

/* ══════════════════════════ §5.8 P0-2：生命周期重放 vs 算法模拟 ══════════════════════════ */
section = '§5.8 重放 vs 模拟（P0-2）'
console.log('\n── §5.8 P0-2：重放历史事件 ≠ 算法模拟，证据不足必须报告')
const p2Events = [
  { id: 'e1', memory_id: 'p2', event_time: '2026-05-01T00:00:00.000Z', seq: 1, to_status: 'active' },
  { id: 'e2', memory_id: 'p2', event_time: '2026-05-02T00:00:00.000Z', seq: 2, to_status: 'dormant' },
  { id: 'e3', memory_id: 'p2', event_time: '2026-05-03T00:00:00.000Z', seq: 3, to_status: 'archived' },
]
const p2Mem = { id: 'p2', status: 'archived', created_at: '2026-04-30T00:00:00.000Z' }
const p2T = Date.parse('2026-05-02T12:00:00.000Z')

t('§5.8 P0-2①：关闭算法模拟时，历史事件仍能重放（replay=true, simulate=false）', () => {
  const r = EVAL.replayLifecycleStateAt({ events: p2Events, mem: p2Mem, T: p2T })
  eq(r.evidence, 'events', '证据类型')
  eq(r.status, 'dormant', 'T 时刻状态')
})
t('§5.8 P0-2②：任意 T 都能重建（T 落在事件之间 → 取最后一条 ≤T 的 to_status）', () => {
  eq(EVAL.replayLifecycleStateAt({ events: p2Events, mem: p2Mem, T: Date.parse('2026-05-01T12:00:00.000Z') }).status, 'active', 'T=05-01 午后')
  eq(EVAL.replayLifecycleStateAt({ events: p2Events, mem: p2Mem, T: p2T }).status, 'dormant', 'T=05-02 午后')
  eq(EVAL.replayLifecycleStateAt({ events: p2Events, mem: p2Mem, T: Date.parse('2026-05-09T00:00:00.000Z') }).status, 'archived', 'T=05-09')
})
t('§5.8 P0-2③：T 之后的事件不得影响 T 时刻状态', () => {
  const withLater = [...p2Events, { id: 'e9', memory_id: 'p2', event_time: '2026-06-01T00:00:00.000Z', seq: 9, to_status: 'deleted' }]
  eq(EVAL.replayLifecycleStateAt({ events: withLater, mem: p2Mem, T: p2T }).status, 'dormant', 'T 之后的事件被算进来了')
  eq(EVAL.replayLifecycleStateAt({ events: p2Events, mem: p2Mem, T: p2T }).status, 'dormant', '同一 T 下有无后续事件必须一致')
})
t('§5.8 P0-2④：同一事件集重复重放结果完全一致（确定性）', () => {
  const a = JSON.stringify(EVAL.replayLifecycleStateAt({ events: p2Events, mem: p2Mem, T: p2T }))
  const b = JSON.stringify(EVAL.replayLifecycleStateAt({ events: [...p2Events].reverse(), mem: p2Mem, T: p2T }))
  eq(b, a, '输入顺序不同导致结果不同（排序不确定）')
})
t('§5.8 P0-2⑤：同一 event_time 的多条事件按 seq 再按 id 排序（输入顺序不得影响结果）', () => {
  const same = '2026-05-02T00:00:00.000Z'
  const low = { id: 'z', memory_id: 'p2', event_time: same, seq: 1, to_status: 'dormant' }
  const high = { id: 'a', memory_id: 'p2', event_time: same, seq: 3, to_status: 'archived' }
  const r1 = EVAL.replayLifecycleStateAt({ events: [high, low], mem: p2Mem, T: p2T })
  const r2 = EVAL.replayLifecycleStateAt({ events: [low, high], mem: p2Mem, T: p2T })
  eq(r1.status, 'archived', 'seq 大的必须后应用')
  eq(r2.status, r1.status, '输入顺序影响了结果')
  const idsOrder = EVAL.sortLifecycleEvents([high, low]).map((x) => String(x.id))
  sameSet(idsOrder, ['z', 'a'], '排序结果集合')
  eq(idsOrder.join(','), 'z,a', '同 event_time 时 seq 小的在前')
})
t('§5.8 P0-2⑥：模拟状态与历史事实可区分（只开 simulate → 必须报 simulation_only_forbidden）', () => {
  const r = EVAL.replayLifecycleStateAt({ events: p2Events, mem: p2Mem, T: p2T, flags: { replay_lifecycle_events: false, simulate_lifecycle_transitions: true } })
  eq(r.evidence, 'simulation_only_forbidden', '证据类型')
  eq(r.status, null, '不得给出伪造状态')
})
t('§5.8 P0-2⑦：只有当前 status、没有事件史 → evidence=insufficient 且 status=null（不得拿现状冒充历史）', () => {
  const r = EVAL.replayLifecycleStateAt({ events: null, mem: p2Mem, T: p2T })
  eq(r.evidence, 'insufficient', '证据类型')
  eq(r.status, null, '不得回显当前 status')
  // 即使当前 status 是 archived，也不得把它当成"T 时刻的历史事实"
  const r2 = EVAL.replayLifecycleStateAt({ mem: { id: 'p3', status: 'archived' }, T: p2T })
  ok(r2.status !== 'archived', '拿当前 status 冒充了历史状态')
  eq(EVAL.LIFECYCLE_FLAGS.simulate_lifecycle_transitions, false, '默认不得开算法模拟')
  eq(EVAL.EXPERIMENT_B_FLAGS.simulate_lifecycle_transitions, false, '实验 B 默认不得开算法模拟')
})

t('§5.8 P0-2⑧：sortLifecycleEvents 第一层——event_time 优先（seq 再大也不能越过时间）', () => {
  const T2 = '2026-06-02T00:00:00.000Z'
  const T1 = '2026-06-01T00:00:00.000Z'
  const out = EVAL.sortLifecycleEvents([{ at: T2, seq: 1, id: 'x' }, { at: T1, seq: 9, id: 'y' }]).map((e) => e.at)
  eq(out, [T1, T2], 'event_time 排序（seq 大也要排在后面）')
  const rev = EVAL.sortLifecycleEvents([{ at: T1, seq: 9, id: 'y' }, { at: T2, seq: 1, id: 'x' }]).map((e) => e.at)
  eq(rev, [T1, T2], '输入顺序不得影响 event_time 排序')
})
t('§5.8 P0-2⑨：sortLifecycleEvents 第二层——同一 event_time 按 seq', () => {
  const T = '2026-06-01T00:00:00.000Z'
  eq(EVAL.sortLifecycleEvents([{ at: T, seq: 2, id: 'p' }, { at: T, seq: 1, id: 'q' }]).map((e) => e.seq), [1, 2], 'seq 升序')
})
t('§5.8 P0-2⑩：sortLifecycleEvents 第三层——同 event_time 同 seq 按 id（决定性兜底）', () => {
  const T = '2026-06-01T00:00:00.000Z'
  eq(EVAL.sortLifecycleEvents([{ at: T, seq: 1, id: 'b' }, { at: T, seq: 1, id: 'a' }]).map((e) => e.id), ['a', 'b'], 'id 兜底升序')
  const rev = EVAL.sortLifecycleEvents([{ at: T, seq: 1, id: 'a' }, { at: T, seq: 1, id: 'b' }]).map((e) => e.id)
  eq(rev, ['a', 'b'], '兜底也必须与输入顺序无关')
})

/* ══════════════════════════ §5.7 归档物理分层（冷备 / 迁出开关 / CRC / 重建） ══════════════════════════ */
section = '§5.7 归档物理分层'
console.log('\n── §5.7 归档：默认冷备、迁出要显式开关、损坏必须可见')
const ARCH_AT = '2026-06-15T00:00:00.000Z'
const ARCH_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-arch-'))
// 迁出模式要求 `MOVE_BODY_ENABLED` 在**模块求值期**为 true；带查询串的 import 会让 ESM 重新求值一份，
// 这样既测到真分支，又不必改产品代码、也不污染默认那份（下面有断言守着"默认仍是 false"）
const ARCHIVE_PATH = path.resolve(CORE, 'archive.js')
const ARCH_MOVE = await (async () => {
  process.env.MIND_ARCHIVE_MOVE_BODY = '1'
  try {
    return await import(`${pathToFileURL(ARCHIVE_PATH).href}?move=1`)
  } finally {
    delete process.env.MIND_ARCHIVE_MOVE_BODY
  }
})()
const archDb = () => {
  const x = new DatabaseSync(':memory:')
  x.exec(SQL)
  return x
}
const putArchived = (dbx, id, quote) => dbx
  .prepare('INSERT INTO memories (id, memory_type, gist, quote, detail, created_at, status) VALUES (?,?,?,?,?,?,?)')
  .run(id, 'episodic', `gist-${id}`, quote, `detail-${id}`, ARCH_AT, 'archived')
/** 统计 SQL 次数，用来验证"读取 IO ≤2" */const countingDb = (dbx) => {
  let n = 0
  const api = {
    prepare(...a) { n += 1; return dbx.prepare(...a) },
    exec(...a) { n += 1; return dbx.exec(...a) },
  }
  return { db: api, io: () => n }
}

t('§5.7 默认冷备：MOVE_BODY_ENABLED=false 时写 pack 不迁出正文（主库 quote/detail 仍在）', () => {
  eq(ARCH.MOVE_BODY_ENABLED, false, '默认必须是 false（只有 MIND_ARCHIVE_MOVE_BODY=1 才迁出）')
  const dbx = archDb()
  putArchived(dbx, 'c1', '原文引用C1')
  const w = ARCH.writePack(dbx, { month: '2026-06', dir: ARCH_DIR, ids: ['c1'] })
  eq(w.entries, 1, 'pack 条目数')
  ok(/2026-06\.pack$/.test(w.path), `pack 路径应按年月：${w.path}`)
  const row = dbx.prepare('SELECT quote, detail FROM memories WHERE id = ?').get('c1')
  eq(row.quote, '原文引用C1', '主库 quote 不得被清空')
  eq(row.detail, 'detail-c1', '主库 detail 不得被清空')
})
t('§5.7 CRC 校验：干净 pack 通过；改一个字节 → bad 报 crc_mismatch 且 corruptEntries 可见', () => {
  const dbx = archDb()
  putArchived(dbx, 'c2', '原文引用C2')
  const w = ARCH.writePack(dbx, { month: '2026-06', dir: ARCH_DIR, ids: ['c2'] })
  eq(ARCH.verifyPack(w.path).ok, true, '干净 pack 应通过')
  const buf = fs.readFileSync(w.path)
  buf[buf.length - 5] ^= 0xff
  fs.writeFileSync(w.path, buf)
  const v = ARCH.verifyPack(w.path)
  eq(v.ok, false, '被改过的 pack 必须判失败')
  eq(v.bad[0] && v.bad[0].reason, 'crc_mismatch', '失败原因')
  const corrupt = ARCH.corruptEntries(w.path)
  ok(corrupt.some((x) => x.id === 'c2'), `corruptEntries 没看到损坏条目：${JSON.stringify(corrupt)}`)
})
t('§5.7 归档验收：archived 记忆结构化查询 100% 命中（3/3）', () => {
  const dbx = archDb()
  const ids = ['c3', 'c4', 'c5']
  ids.forEach((id) => putArchived(dbx, id, `引用-${id}`))
  ARCH.writePack(dbx, { month: '2026-06', dir: ARCH_DIR, ids })
  const miss = ids.filter((id) => {
    const r = dbx.prepare('SELECT gist, status FROM memories WHERE id = ?').get(id)
    return !(r && r.status === 'archived' && r.gist === `gist-${id}`)
  })
  ok(miss.length === 0, `这些 archived 记忆结构化查询没命中：${miss.join(',')}`)
})
t('§5.7 归档验收：readArchivedQuote 与原文**逐字节**一致；读取 IO ≤2', () => {
  const dbx = archDb()
  const quote = ' 逐字节·引用——“引号”与换行\n也在内 ' // 首尾带空格/换行：任何 trim/归一都会被抓到
  putArchived(dbx, 'c6', quote)
  const w = ARCH.writePack(dbx, { month: '2026-06', dir: ARCH_DIR, ids: ['c6'] })
  const got = ARCH.readArchivedQuote(dbx, 'c6', w.path)
  ok(Buffer.from(String(got)).equals(Buffer.from(quote)), `读回的 quote 与原文不一致：${JSON.stringify(got)}`)
  const c = countingDb(dbx)
  ARCH.readArchivedQuote(c.db, 'c6', w.path)
  ok(c.io() <= 2, `读取一次用了 ${c.io()} 次 SQL（§5.7 要求 IO ≤2）`)
})
t('§5.7 rebuildIndexes：restore 后重建索引必须真的写入 memory_gram（不是空转）', () => {
  const dbx = archDb()
  putArchived(dbx, 'c7', '重建索引用')
  const before = dbx.prepare('SELECT count(*) AS c FROM memory_gram WHERE memory_id = ?').get('c7').c
  const r = ARCH.rebuildIndexes(dbx)
  const after = dbx.prepare('SELECT count(*) AS c FROM memory_gram WHERE memory_id = ?').get('c7').c
  eq(before, 0, '夹具前提：重建前该记忆没有 gram 行')
  ok(r.rebuilt > 0, `rebuildIndexes 报 rebuilt=${r.rebuilt}`)
  ok(after > 0, `重建后仍然 0 行 —— 空转（${after}）`)
})

t('§5.7 迁出模式：MIND_ARCHIVE_MOVE_BODY=1 时，正文落 pack 后必须从主库清空', () => {
  eq(ARCH_MOVE.MOVE_BODY_ENABLED, true, '开关打开后 MOVE_BODY_ENABLED 必须为 true（否则整条迁出分支是死代码）')
  eq(ARCH.MOVE_BODY_ENABLED, false, '默认那份必须仍是 false —— 证明开关是求值期读取的，不是全局污染')
  const dbx = archDb()
  putArchived(dbx, 'mv1', ' 迁出·原文 ')
  const w = ARCH_MOVE.writePack(dbx, { month: '2026-06', dir: ARCH_DIR, ids: ['mv1'] })
  eq(w.entries, 1, 'pack 条目数')
  eq(dbx.prepare('SELECT quote FROM memories WHERE id = ?').get('mv1').quote, null, '迁出后主库 quote 必须被清空')
})
t('§5.7 迁出模式：清空后仍能从 pack **逐字节**取回（迁出 ≠ 丢失）', () => {
  const dbx = archDb()
  const orig = ' 迁出·逐字节\n第二行 '
  putArchived(dbx, 'mv2', orig)
  const w = ARCH_MOVE.writePack(dbx, { month: '2026-06', dir: ARCH_DIR, ids: ['mv2'] })
  const got = ARCH_MOVE.readArchivedQuote(dbx, 'mv2', w.path)
  ok(Buffer.from(String(got)).equals(Buffer.from(orig)), `从 pack 取回的内容与原文不一致：${JSON.stringify(got)}`)
})

/* ══════════════════════════ §6.3 19 维与语义边界 ══════════════════════════ */
section = '§6.3 语义边界'
console.log('\n── §6.3 19 维与语义边界（不得互相推导）')
const s63 = docSection(/^### 6\.3 /, /^### 6\.4 /)
const boundaryPairs = cellRows(s63)
  .filter((c) => c.length === 3 && /^[a-z_]+$/.test(unq(c[0])) && /^[a-z_]+$/.test(unq(c[2])))
  .map((c) => [unq(c[0]), unq(c[2])])

t('§6.3 19 维：6 基础 + 13 扩展，两组互不重叠', () => {
  eq(C.BASE_TRAITS.length, 6, '基础维数量')
  eq(C.EXTENDED_TRAITS.length, 13, '扩展维数量')
  const overlap = C.BASE_TRAITS.filter((d) => C.EXTENDED_TRAITS.includes(d))
  ok(overlap.length === 0, `两组有交集：${overlap.join(',')}`)
  eq(new Set([...C.BASE_TRAITS, ...C.EXTENDED_TRAITS]).size, 19, '并集去重后数量')
})
t('§6.3 语义边界表：文档里每一对"不等同"的维度都必须分属不同组（不得视为同一维）', () => {
  ok(boundaryPairs.length >= 2, `§6.3 语义边界表只解析出 ${boundaryPairs.length} 对，解析可能失效`)
  const all = [...C.BASE_TRAITS, ...C.EXTENDED_TRAITS]
  const bad = []
  for (const [a, b] of boundaryPairs) {
    if (!all.includes(a) || !all.includes(b)) bad.push(`${a}/${b}: 不在 19 维里`)
    else if (C.BASE_TRAITS.includes(a) === C.BASE_TRAITS.includes(b)) bad.push(`${a}/${b}: 同属一组，语义边界没有落到数据上`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('§6.3 维度治理③：评分权重表 19 键、各出现一次、和**精确 === 1**', () => {
  const W = PRS.PERSONALITY_SCORE_WEIGHTS
  const all = [...C.BASE_TRAITS, ...C.EXTENDED_TRAITS]
  sameSet(Object.keys(W), all, '权重键 vs 19 维')
  eq(Object.values(W).reduce((a, b) => a + b, 0), 1, '权重和（必须精确等于 1，不允许 0.9999…）')
  const bad = Object.entries(W).filter(([, w]) => typeof w !== 'number' || !(w > 0) || !(w < 1)).map(([k]) => k)
  ok(bad.length === 0, `这些维的权重不是 (0,1) 内的数：${bad.join(',')}`)
})
t('§6.3 维度治理③：personalityScore 线性——某维取值 1 时分数 == 其权重，翻倍增量也 == 其权重（抓"同一维算两次"）', () => {
  const W = PRS.PERSONALITY_SCORE_WEIGHTS
  const all = [...C.BASE_TRAITS, ...C.EXTENDED_TRAITS]
  const bad = []
  for (const dim of all) {
    const s1 = PRS.personalityScore({ [dim]: 1 })
    const s2 = PRS.personalityScore({ [dim]: 2 })
    if (Math.abs(s1 - W[dim]) > 1e-9) bad.push(`${dim}: score(1)=${s1} ≠ 权重 ${W[dim]}`)
    if (Math.abs((s2 - s1) - W[dim]) > 1e-9) bad.push(`${dim}: 翻倍增量 ${s2 - s1} ≠ 权重 ${W[dim]}（该维被重复计权？）`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('§6.3 维度治理②：只动一维时其余 18 维一一不变（19 维逐维差分）', () => {
  const all = [...C.BASE_TRAITS, ...C.EXTENDED_TRAITS]
  const bad = []
  for (const dim of all) {
    const dbx = new DatabaseSync(':memory:')
    dbx.exec(SQL)
    // 13 个扩展维默认 evolution_enabled=0（§6.6 种子决定）；差分探针要测"改一维是否连带别维"，先只开这一维的演化
    dbx.exec(`UPDATE traits SET evolution_enabled = 1 WHERE dim = ${q(dim)}`)
    // 成长弧线为 decreasing 的维，正向 +1 会 outside_arc（§6.6），按方向取号
    const dir = C.GROWTH_ARC[dim] && C.GROWTH_ARC[dim].direction
    const delta = dir === 'decreasing' ? -1 : 1
    const r = PRS.applyTraitDelta(dbx, dim, delta)
    const changed = Object.keys(r.after).filter((k) => r.before[k] !== r.after[k])
    if (!r || r.ok !== true) {
      // §6.2 的 freeze 维按定义"不可改"：此时唯一合法的结局是**一维都没变**
      if (r && r.reason === 'frozen' && changed.length === 0) continue
      bad.push(`${dim}: applyTraitDelta 失败（${r && r.reason}）`)
      continue
    }
    if (changed.length !== 1 || changed[0] !== dim) bad.push(`改 ${dim} 连带改了 [${changed.filter((x) => x !== dim).join(',')}]`)
    if (r.before[dim] === r.after[dim]) bad.push(`${dim}: 值根本没变，探针失效`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('§6.3 维度治理②：文档那几对"不等同维度"逐对——改一个，另一个必须**一点不动**', () => {
  const bad = []
  for (const [a, b] of boundaryPairs) {
    const dbx = new DatabaseSync(':memory:')
    dbx.exec(SQL)
    dbx.exec(`UPDATE traits SET evolution_enabled = 1 WHERE dim = ${q(a)}`)
    dbx.exec(`UPDATE traits SET evolution_enabled = 1 WHERE dim = ${q(b)}`)
    const r = PRS.applyTraitDelta(dbx, a, 3)
    if (!r || r.ok !== true) { bad.push(`${a}: applyTraitDelta 失败（${r && r.reason}）`); continue }
    if (r.before[a] === r.after[a]) bad.push(`${a}: 值没变，探针失效`)
    if (r.before[b] !== r.after[b]) bad.push(`改 ${a} 连带改了 ${b}（文档：二者"不等同、不得互相推导"）`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('§6.3 维度治理①：19 维每维都要有独立定义（GROWTH_ARC 有方向/带、DRIFT_BUCKETS 有桶）', () => {
  const all = [...C.BASE_TRAITS, ...C.EXTENDED_TRAITS]
  const noArc = all.filter((d) => !C.GROWTH_ARC[d] || !C.GROWTH_ARC[d].direction || C.GROWTH_ARC[d].band !== C.GROWTH_ARC_BAND)
  ok(noArc.length === 0, `这些维缺独立的成长弧线条目：${noArc.join(',')}`)
  const noBucket = all.filter((d) => !C.DRIFT_BUCKETS[d])
  ok(noBucket.length === 0, `这些维缺漂移预算桶：${noBucket.join(',')}`)
  const dirs = new Set(Object.values(C.GROWTH_ARC).map((x) => x.direction))
  sameSet([...dirs], C.ARC_DIRECTIONS, '弧线方向取值 vs 允许集合')
})

/* ══════════════════════════ §6.5 关系四维（常量落在 values.js，本批可查） ══════════════════════════ */
section = '§6.5 关系四维'
console.log('\n── §6.5 关系四维增量 / 衰减')
const relNorm = (s) => s.replace(/_/g, '').toLowerCase()
const REL_ALIAS = {
  gain: ['gain', 'up', 'positive', 'increment'],
  loss: ['loss', 'down', 'negative', 'conflict', 'penalty'],
  deceive: ['deceive', 'deception', 'betray', 'deceived'],
  halfLifeDays: ['halfLifeDays', 'halfLife', 'half_life_days'],
  decay: ['decay'],
}
const relField = (rec, concept) => {
  const hits = REL_ALIAS[concept].filter((k) => Object.hasOwn(rec, k))
  if (hits.length > 1) throw new Error(`RELATION 里概念 ${concept} 有多个字段：${hits.join(',')}`)
  return hits[0] ?? null
}
{
  const docRel = {}
  for (const [k, v] of Object.entries(D.docRelation)) docRel[relNorm(k)] = v
  const implRel = {}
  for (const [k, v] of Object.entries(C.RELATION)) implRel[relNorm(k)] = v

  t('§6.5 关系维度名双向（familiarity / closeness / trust / mood_debt）', () => {
    sameSet([...C.RELATION_DIMS].map(relNorm), Object.keys(docRel), 'constants.RELATION_DIMS vs §6.5 关系表')
    sameSet(Object.keys(implRel), Object.keys(docRel), 'constants.RELATION 的键 vs §6.5 关系表')
  })
  for (const [dimKey, want] of Object.entries(docRel)) {
    const docName = Object.keys(D.docRelation).find((n) => relNorm(n) === dimKey)
    t(`§6.5 关系维 ${docName}：增益/损失/半衰期/是否衰减与文档逐项一致`, () => {
      const rec = implRel[dimKey]
      ok(rec, `constants.RELATION 里没有维度 ${docName}`)
      for (const concept of ['gain', 'loss', 'deceive', 'halfLifeDays', 'decay']) {
        const field = relField(rec, concept)
        if (Object.hasOwn(want, concept)) {
          ok(field, `文档给了 ${docName}.${concept}=${want[concept]}，实现里没有对应字段`)
          if (concept === 'decay') eq(rec[field], want.decay, `${docName}.decay`)
          else close(Math.abs(rec[field]), Math.abs(want[concept]), 1e-12, `${docName}.${concept}`)
        } else {
          ok(!field, `文档没给 ${docName}.${concept}，实现却写了 ${field}=${rec[field]}`)
        }
      }
      const known = new Set(Object.values(REL_ALIAS).flat())
      const extra = Object.keys(rec).filter((k) => !known.has(k))
      ok(extra.length === 0, `${docName} 有文档未登记的字段：${extra.join(',')}`)
    })
  }
}

/* ══════════════════════════ 收尾：§9.2 事件名（DDL 与常量双向） ══════════════════════════ */
section = '§9.2 事件名'
console.log('\n── §9.2 事件名（outbox CHECK 双向）')
t('§9.2 EVENT_TYPES 双向一致（11 种，文档逐字）', () => {
  sameSet([...C.EVENT_TYPES], D.docEvents, 'constants.EVENT_TYPES vs §9.2 事件清单')
  eq(D.docEvents.length, 11, '§9.2 事件个数')
})
t('§9.2 outbox.type 的 CHECK 接受全部 11 种、拒绝未登记事件', () => {
  for (const ty of D.docEvents) accepts(() => ins('outbox', { id: `o${(seq += 1)}`, type: ty, created_at: '2026-01-01T00:00:00Z' }), `outbox.type=${ty}`)
  rejects(() => ins('outbox', { id: 'obad', type: 'memory.deleted', created_at: '2026-01-01T00:00:00Z' }), "outbox.type='memory.deleted'")
})

/* ══════════════════════════ §7.4 快照字段（双向 + 白名单） ══════════════════════════ */
section = '§7.4 快照字段'
console.log('\n── §7.4 context_snapshots 字段（双向）')
const s74 = docSection(/^### 7\.4 /, /^### 7\.5 /)
const snapFields = (() => {
  // 形如 `snapshot_id / model / … / body_hash`：一个反引号里用 / 分隔
  const seg = grab(/\*\*快照字段\*\*：([^\n]+)/, s74, '§7.4 快照字段').split('；')[0]
  return [...seg.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1].split('/')).map((s) => s.trim()).filter(Boolean)
})()
const snapCols = db.prepare('PRAGMA table_info(context_snapshots)').all().map((c) => c.name)

t('§7.4 的 11 个快照字段全部在 context_snapshots 里（逐字）', () => {
  eq(snapFields.length, 11, '§7.4 快照字段个数')
  const missing = snapFields.filter((f) => !snapCols.includes(f))
  ok(missing.length === 0, `缺列：${missing.join(',')}`)
})
t('§7.4 反向：context_snapshots 的列 == 文档字段 ∪ COLUMN_EXTRA_OWN（多一列少一列都红）', () => {
  sameSet(snapCols, [...snapFields, ...extraColsOf('context_snapshots')], 'DDL 列 vs 文档字段 ∪ registry 登记')
})
t('§7.4 数量下限（文档与登记同时被删一个字段也拦得住）', () => {
  // 与集合相等冗余，但验的是同一事实的另一个方向：两边一起缩水时集合相等会通过
  ok(snapFields.length >= 11, `文档 §7.4 只解析出 ${snapFields.length} 个字段（下限 11）`)
  ok(snapCols.length >= 15, `context_snapshots 只有 ${snapCols.length} 列（下限 15 = 文档 11 + 登记 4）`)
})
t('registry：COLUMN_EXTRA_OWN 登记的列必须真的在 DDL 里（防陈旧登记）', () => {
  const stale = COLUMN_EXTRA_OWN.filter((c) => !db.prepare(`PRAGMA table_info(${c.table})`).all().some((col) => col.name === c.column))
    .map((c) => `${c.table}.${c.column}`)
  ok(stale.length === 0, `登记了但表里没有这些列：${stale.join(',')}`)
})

/* ══════════════════════════ §10.1 审批绑定项 ══════════════════════════ */
section = '§10.1 审批绑定项'
console.log('\n── §10.1 approval_requests 绑定项（逐列、逐字）')
const s101 = docSection(/^### 10\.1 /, /^### 10\.2 /)
const approvalCols = db.prepare('PRAGMA table_info(approval_requests)').all().map((c) => c.name)
const bindItems = (() => {
  const rows = cellRows(s101)
  const bi = rows.findIndex((c) => unq(c[0]) === '绑定项')
  if (bi < 0) throw new Error('§10.1 找不到"绑定项"表')
  const out = []
  for (const c of rows.slice(bi + 1)) {
    if (c.length !== 2 || !/^`/.test(c[0])) break
    for (const m of c[0].matchAll(/`([a-z_]+)`/g)) out.push(m[1])
  }
  return out
})()
for (const item of bindItems.filter((x) => x !== 'approval_id')) {
  t(`§10.1 审批必须绑定 ${item}（列名逐字相同）`, () => {
    ok(approvalCols.includes(item), `approval_requests 里没有 ${item}（实际列：${approvalCols.join(',')}）`)
  })
}
t('§10.1 approval_id 由主键 id 承担（文档 8 项绑定齐备）', () => {
  eq(bindItems.length, 8, '§10.1 绑定项个数')
  ok(bindItems.includes('approval_id'), '§10.1 绑定项里应有 approval_id')
  ok(approvalCols.includes('id'), 'approval_requests 没有 id 主键')
})

/* ══════════════════════════ §9.2 outbox 状态四态 ══════════════════════════ */
section = '§9.2 outbox 状态'
console.log('\n── §9.2 outbox 状态（退避 → 死信）')
/** 从 DDL 语句体里解析 CHECK (col IN (...)) 的封闭枚举，并判定该列是否带【实现自设】标注 */
function parseCheckEnums(sql) {
  const out = []
  const re = /CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\(/g
  let m
  while ((m = re.exec(sql))) {
    const end = sql.indexOf('\n);', m.index)
    const body = sql.slice(m.index, end < 0 ? sql.length : end + 3)
    const lines = body.split(/\r?\n/)
    const lineOf = (idx) => body.slice(0, idx).split(/\r?\n/).length - 1
    for (const c of body.matchAll(/(?<!NOT )\b(\w+)\s+IN\s*\(([^)]*)\)/g)) {
      const values = [...c[2].matchAll(/'([^']+)'/g)].map((x) => x[1])
      if (!values.length) continue
      if (values.every((v) => /^\d+$/.test(v))) continue // 0/1 开关不是枚举
      // 上溯到该列的定义行，再看紧邻其上的注释块里有没有【实现自设】
      const colRe = new RegExp(`^\\s*${c[1]}\\b`)
      let defLine = -1
      for (let k = lineOf(c.index); k >= 0; k -= 1) {
        if (colRe.test(lines[k])) { defLine = k; break }
        if (/^\s*\)/.test(lines[k])) break
      }
      let annotated = false
      if (defLine >= 0) {
        for (let k = defLine - 1; k >= 0; k -= 1) {
          const tx = lines[k].trim()
          if (tx === '') continue
          if (!tx.startsWith('--')) break
          if (tx.includes('【实现自设】')) annotated = true
        }
      }
      out.push({ table: m[1], col: c[1], values, annotated })
    }
  }
  return out
}
const enumChecks = parseCheckEnums(SQL)
const enumOf = (table, col) => enumChecks.find((e) => e.table === table && e.col === col)

t('§9.2 outbox.status 四态双向（pending/processing/done/dead，缺一即红）', () => {
  const e = enumOf('outbox', 'status')
  ok(e, 'outbox.status 没有封闭枚举 CHECK')
  // 文档依据：§9.2 指数退避 → 死信；§7.5 自检第 10 项 `dead = 0`。
  // `processing` 是"投递中"的在途态（文档未枚举状态名，属实现自设，已在下面登记）。
  sameSet(e.values, ['pending', 'processing', 'done', 'dead'], 'outbox.status 枚举 vs 契约四态')
})
t('§9.2 outbox.status 行为：四态都接受、未登记状态拒绝', () => {
  for (const st of ['pending', 'processing', 'done', 'dead']) {
    accepts(() => ins('outbox', { id: `os${(seq += 1)}`, type: 'turn.ended', status: st, created_at: '2026-01-01T00:00:00Z' }), `outbox.status=${st}`)
  }
  rejects(() => ins('outbox', { id: 'osbad', type: 'turn.ended', status: 'queued', created_at: '2026-01-01T00:00:00Z' }), "outbox.status='queued'")
})

/* ══════════════════════════ 防编造：文档里没有出处的枚举 ══════════════════════════ */
section = '防编造枚举'
console.log('\n── 防编造：DDL 枚举必须有文档出处或显式登记')
/**
 * 文档中对该取值（英文原文）的出现次数。
 * 判据（来自审核口径）：一个封闭枚举的取值，要么文档里逐字出现（有出处），
 * 要么该枚举必须被显式登记为"实现自设 + 小节依据"。二者皆无 = 编造。
 */
const docLower = DOC.toLowerCase()
const hitCache = new Map()
const docHits = (v) => {
  if (!hitCache.has(v)) {
    const re = new RegExp(`(?<![a-z0-9_])${reEsc(v.toLowerCase())}(?![a-z0-9_])`, 'g')
    hitCache.set(v, (docLower.match(re) || []).length)
  }
  return hitCache.get(v)
}
/**
 * 「实现自设」的**权威登记**是 `next/core/registry.js`（机器可读）；`schema-extra-*.md` 只作人读说明。
 * 三类分开、互不串味：
 *   ENUM_OWN       枚举取值自设   ↔ schema.sql `【实现自设】`
 *   CONSTRAINT_OWN 列约束自设     ↔ schema.sql `【实现自设·约束】`（行为验证）
 *   INDEX_OWN      索引选择       ↔ 无标注，仅本表声明
 */
const enumOwn = ENUM_OWN.map((e) => ({ ...e, key: `${e.table}.${e.column}` }))
const regOf = (e) => enumOwn.find((r) => r.key === `${e.table}.${e.col}`)
const unproven = (e) => e.values.filter((v) => docHits(v) === 0)

const SQL_LINES = SQL.split(/\r?\n/)
const enumMarkerLines = SQL_LINES.map((l, i) => (l.includes('【实现自设】') ? i : -1)).filter((i) => i >= 0)
const constraintMarkerLines = SQL_LINES.map((l, i) => (l.includes('【实现自设·约束】') ? i : -1)).filter((i) => i >= 0)
const keyOf = (o) => `${o.table}.${o.column}`
/** 某类标注吸附到的「表.列」（标注行之后 5 行内出现的列名） */
function markedKeys(markerLines, entries) {
  const out = new Set()
  for (const i of markerLines) {
    const win = SQL_LINES.slice(i, i + 5).join('\n')
    for (const e of entries) if (new RegExp(`(?<![a-z0-9_])${reEsc(e.column)}(?![a-z0-9_])`).test(win)) out.add(keyOf(e))
  }
  return out
}
/** 按 DDL 生成一条"最小可插入行"，可省略/覆盖指定列（用于约束的行为验证） */
const DUMMY_TEXT = { memory_type: 'episodic', kind: 'basic', sensitivity: 'personal' }
function minimalRow(table, { omit = [], over = {} } = {}) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all()
  const row = {}
  for (const c of cols) {
    const type = String(c.type).toUpperCase()
    if (c.pk === 1) {
      if (type === 'TEXT') row[c.name] = `k${(seq += 1)}`
      continue
    }
    if (c.notnull === 1 && c.dflt_value === null) {
      row[c.name] = /INT|REAL|NUM|DOUB|FLOA/.test(type) ? 1 : (DUMMY_TEXT[c.name] || 'x')
    }
  }
  for (const k of omit) delete row[k]
  return { ...row, ...over }
}
const tryIns = (table, row) => { try { ins(table, row); return null } catch (e) { return e.message } }

t('registry：registryProblems() 为空（缺字段 / 重复登记 / 同一列串味）', () => {
  eq(registryProblems(), [], 'registryProblems()')
})
t('registry：三类登记的键集合两两不相交（枚举 / 约束 / 索引）', () => {
  const enumKeys = ENUM_OWN.map(keyOf)
  const consKeys = CONSTRAINT_OWN.map(keyOf)
  const idxKeys = INDEX_OWN.map((i) => `${i.table}.${i.columns.join(',')}`)
  const pairs = [[enumKeys, '枚举', consKeys, '约束'], [enumKeys, '枚举', idxKeys, '索引'], [consKeys, '约束', idxKeys, '索引']]
  for (const [a, an, b, bn] of pairs) {
    const inter = a.filter((k) => b.includes(k))
    ok(inter.length === 0, `${an} 与 ${bn} 串味：${inter.join(',')}`)
  }
  eq(new Set(enumKeys).size, enumKeys.length, '枚举登记有重复键')
  eq(new Set(consKeys).size, consKeys.length, '约束登记有重复键')
  eq(new Set(idxKeys).size, idxKeys.length, '索引登记有重复键')
})
t('防编造：枚举取值须在文档逐字出现，否则该列须带【实现自设】且登记在 ENUM_OWN', () => {
  ok(enumChecks.length >= 8, `只解析到 ${enumChecks.length} 个封闭枚举，解析可能失效`)
  const bad = []
  for (const e of enumChecks) {
    const missing = unproven(e)
    if (!missing.length) continue
    const key = `${e.table}.${e.col}`
    if (!e.annotated) bad.push(`${key}: 无【实现自设】标注（无出处取值 [${missing.join(',')}]）`)
    else if (!regOf(e)) bad.push(`${key}: 有标注但 registry.js 的 ENUM_OWN 未登记（[${missing.join(',')}]）`)
  }
  ok(bad.length === 0, `编造或未声明：${bad.join('；')}`)
})
t('防编造：标了【实现自设】的列，必须至少有一个取值在文档里查不到（防把文档要求降级为自设）', () => {
  const bad = enumChecks.filter((e) => e.annotated && unproven(e).length === 0).map((e) => `${e.table}.${e.col}`)
  ok(bad.length === 0, `这些列的全部取值都能在文档里找到，却被标成【实现自设】（等于把文档要求偷偷降级）：${bad.join(',')}`)
})
t('防编造：DDL 的【实现自设】标注 ⇔ ENUM_OWN 登记（双向，标注数一致）', () => {
  const annotated = enumChecks.filter((e) => e.annotated).map((e) => `${e.table}.${e.col}`)
  sameSet(annotated, enumOwn.map((r) => r.key), 'DDL 标注的枚举列 vs ENUM_OWN')
  eq(enumMarkerLines.length, annotated.length, '【实现自设】标注条数 vs 带枚举标注的列数（不等说明有孤立标注挂错地方）')
})
t('防编造：ENUM_OWN.values 与 DDL CHECK 的取值集合必须相等（双向，登记说了不算）', () => {
  const bad = []
  for (const r of enumOwn) {
    const e = enumOf(r.table, r.column)
    if (!e) { bad.push(`${r.key}: DDL 里没有该 CHECK 枚举`); continue }
    try { sameSet(e.values, r.values, `${r.key} 的 values vs DDL`) } catch (err) { bad.push(err.message) }
  }
  ok(bad.length === 0, bad.join('；'))
})
t('防编造：ENUM_OWN.docDefined 声称有文档出处的取值必须真在文档里出现（不许谎称出处）', () => {
  const bad = []
  for (const r of enumOwn) {
    for (const v of r.docDefined || []) if (docHits(v) === 0) bad.push(`${r.key} 的 docDefined 含文档里 0 次出现的「${v}」`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('§4.3 memory_relations.relation 不得有文档无出处的枚举（本轮审核抓到过的编造）', () => {
  const e = enumOf('memory_relations', 'relation')
  if (!e) return // 文档全文未定义关系类型：不设枚举是对的
  const missing = unproven(e)
  if (!missing.length) return
  ok(e.annotated && regOf(e), `编造的枚举：${missing.join(',')} 在文档里 0 次出现，且该列没有【实现自设】标注或未在 ENUM_OWN 登记`)
})
t('自设约束：CONSTRAINT_OWN 每条都与 DDL 实际行为一致（not_null / positive / max_length 行为验证）', () => {
  const bad = []
  for (const c of CONSTRAINT_OWN) {
    const key = `${c.table}.${c.column}`
    if (c.kind === 'not_null') {
      const miss = tryIns(c.table, minimalRow(c.table, { omit: [c.column] }))
      if (miss === null) bad.push(`${key}: 登记 NOT NULL，但省略该列的插入成功了`)
      const withVal = tryIns(c.table, minimalRow(c.table))
      if (withVal !== null) bad.push(`${key}: 给值反而插不进去（${withVal}）`)
    } else if (c.kind === 'positive') {
      const bad1 = tryIns(c.table, minimalRow(c.table, { over: { [c.column]: -1 } }))
      if (bad1 === null) bad.push(`${key}: 登记 > 0，但插入 -1 成功了（DDL 的下界没了）`)
      const ok1 = tryIns(c.table, minimalRow(c.table, { over: { [c.column]: 1 } }))
      if (ok1 !== null) bad.push(`${key}: 插入 1 被拒（${ok1}）`)
    } else if (c.kind === 'max_length') {
      const bad1 = tryIns(c.table, minimalRow(c.table, { over: { [c.column]: 'a'.repeat(c.value + 1) } }))
      if (bad1 === null) bad.push(`${key}: 登记 <=${c.value}，但插 ${c.value + 1} 个字符成功了（DDL 的上限没了）`)
      const ok1 = tryIns(c.table, minimalRow(c.table, { over: { [c.column]: 'a'.repeat(c.value) } }))
      if (ok1 !== null) bad.push(`${key}: 插 ${c.value} 个字符被拒（${ok1}）`)
    } else {
      bad.push(`${key}: 未登记的 kind=${c.kind}`)
    }
  }
  ok(bad.length === 0, bad.join('；'))
})
t('自设约束：【实现自设·约束】标注 ⇔ CONSTRAINT_OWN 登记（双向，且标注数一致）', () => {
  const marked = markedKeys(constraintMarkerLines, CONSTRAINT_OWN)
  sameSet([...marked], CONSTRAINT_OWN.map(keyOf), '标注吸附到的列 vs CONSTRAINT_OWN')
  eq(constraintMarkerLines.length, CONSTRAINT_OWN.length, '【实现自设·约束】标注条数 vs 登记条数')
})
t('自设索引：INDEX_OWN 每条都与 DDL 里的真实索引一致（存在 + unique 标志）', () => {
  const facts = (table) => db.prepare(`PRAGMA index_list('${table}')`).all().map((ix) => ({
    name: ix.name,
    unique: Number(ix.unique) === 1,
    columns: db.prepare(`PRAGMA index_info('${ix.name}')`).all().map((c) => c.name),
  }))
  const bad = []
  for (const i of INDEX_OWN) {
    const all = facts(i.table)
    const hit = all.find((f) => f.unique === i.unique
      && f.columns.length === i.columns.length
      && f.columns.every((c, k) => c === i.columns[k]))
    if (!hit) {
      const seen = all.map((f) => `${f.columns.join(',')}${f.unique ? '/UNIQUE' : ''}`).join(' | ') || '无索引'
      bad.push(`${i.table}(${i.columns.join(',')}) unique=${i.unique} 在 DDL 里没有对应索引（实际：${seen}）`)
    }
  }
  ok(bad.length === 0, bad.join('；'))
})
t('自设索引：unique:false 时同值两条都必须插入成功（守住 §5.2"合并而非拒绝"语义）', () => {
  const bad = []
  for (const i of INDEX_OWN) {
    const val = `dup-${i.table}-${i.columns.join('_')}`
    const over = Object.fromEntries(i.columns.map((c) => [c, val]))
    const first = tryIns(i.table, minimalRow(i.table, { over }))
    const second = tryIns(i.table, minimalRow(i.table, { over }))
    if (i.unique) {
      if (first !== null) bad.push(`${i.table}(${i.columns.join(',')}) 登记 UNIQUE，但第一条插不进去（${first}）`)
      if (second === null) bad.push(`${i.table}(${i.columns.join(',')}) 登记 UNIQUE，但同值第二条插进去了`)
    } else {
      if (first !== null) bad.push(`${i.table}(${i.columns.join(',')}) 登记非唯一，但第一条插不进去（${first}）`)
      if (second !== null) bad.push(`${i.table}(${i.columns.join(',')}) 登记非唯一，但同值第二条被拒（${second}）`)
    }
  }
  ok(bad.length === 0, bad.join('；'))
})
t('自设索引：索引登记不得带枚举/约束标注（三类不许串到标注层）', () => {
  const bad = []
  const allMarkers = [...enumMarkerLines, ...constraintMarkerLines]
  for (const i of INDEX_OWN) {
    for (const col of i.columns) {
      const has = allMarkers.some((n) => new RegExp(`(?<![a-z0-9_])${reEsc(col)}(?![a-z0-9_])`).test(SQL_LINES.slice(n, n + 5).join('\n')))
      if (has) bad.push(`${i.table}.${col} 是索引选择（无需标注），却出现在【实现自设】/【实现自设·约束】标注附近`)
    }
  }
  ok(bad.length === 0, bad.join('；'))
})
/* ══════════════════════════ registry 注入自测（元检查：门禁本身不能是空转） ══════════════════════════ */
section = 'registry 注入自测'
console.log('\n── registry 注入自测（喂脏数据必须报出来；唯一探针名防固定串）')
const P_ENUM = 'zzz_probe_enum'
const P_CONS = 'zzz_probe_cons'
const P_IDX = 'zzz_probe_idx'
const P_EXTRA = 'zzz_probe_extra'
const dirtyEnumNoReason = { table: P_ENUM, column: 'c', values: ['a', 'b'], docRef: '§1', reason: '' }
const dirtyEnumBadDD = { table: P_ENUM, column: 'c', values: ['a', 'b', 'c', 'd'], docDefined: ['c', 'zzz'], docRef: '§1', reason: 'r' }
const dirtyEnumFullDD = { table: P_ENUM, column: 'c', values: ['a', 'b'], docDefined: ['a', 'b'], docRef: '§1', reason: 'r' }
const dirtyConstraintKind = { table: P_CONS, column: 'c', kind: 'weird', docRef: '§1', reason: 'r' }
const dirtyConstraintNoVal = { table: P_CONS, column: 'c', kind: 'max_length', docRef: '§1', reason: 'r' }
const dirtyIndexUnique = { table: P_IDX, columns: ['c'], unique: 'yes', docRef: '§1', reason: 'r' }
const dirtyExtraNoRef = { table: P_EXTRA, column: 'c', reason: 'r' }
const has = (arr, kw) => arr.some((p) => String(p).includes(kw))
const throwsLike = (fn, re, what) => {
  let msg = null
  try { fn() } catch (e) { msg = String(e && e.message) }
  if (msg === null) throw new Error(`${what}：应抛错却正常返回`)
  if (!re.test(msg)) throw new Error(`${what}：抛错信息不含 ${re}（${msg}）`)
}
const SNAP = registrySnapshot()

t('无参：enumProblems() 必须抛错（默认参数不得存在）', () => {
  throwsLike(() => enumProblems(), /必须显式传入数组/, 'enumProblems()')
})
t('无参：constraintProblems() 必须抛错', () => {
  throwsLike(() => constraintProblems(), /必须显式传入数组/, 'constraintProblems()')
})
t('无参：indexProblems() 必须抛错', () => {
  throwsLike(() => indexProblems(), /必须显式传入数组/, 'indexProblems()')
})
t('无参：columnExtraProblems() 必须抛错', () => {
  throwsLike(() => columnExtraProblems(), /必须显式传入数组/, 'columnExtraProblems()')
})
t('无参：tableProblems() 必须抛错', () => {
  throwsLike(() => tableProblems(), /必须显式传入数组/, 'tableProblems()')
})

t('注入：enum 缺 reason → 报出且含唯一探针名 + reason', () => {
  const p = enumProblems([dirtyEnumNoReason])
  ok(p.length > 0, '脏 enum 没被报出（enumProblems 可能是空转）')
  ok(has(p, P_ENUM), `报错没定位到注入记录：${JSON.stringify(p)}`)
  ok(has(p, 'reason'), `报错信息没提到 reason：${JSON.stringify(p)}`)
})
t('注入：enum 的 docDefined 越界 → 报出且含探针名 + docDefined', () => {
  const p = enumProblems([dirtyEnumBadDD])
  ok(has(p, P_ENUM) && has(p, 'docDefined'), `没报出 docDefined 越界：${JSON.stringify(p)}`)
})
t('注入：enum 的 docDefined 全覆盖 → 报"不该登记为自设"', () => {
  const p = enumProblems([dirtyEnumFullDD])
  ok(has(p, P_ENUM) && has(p, '不该登记为自设'), `全覆盖没被报出：${JSON.stringify(p)}`)
})
t('注入：constraint 的 kind 非法 → 报出且含探针名 + kind', () => {
  const p = constraintProblems([dirtyConstraintKind])
  ok(has(p, P_CONS) && has(p, 'kind'), `没报出 kind 非法：${JSON.stringify(p)}`)
})
t('注入：constraint 的 max_length 缺 value → 报出且含探针名 + value', () => {
  const p = constraintProblems([dirtyConstraintNoVal])
  ok(has(p, P_CONS) && has(p, 'value'), `没报出缺 value：${JSON.stringify(p)}`)
})
t('注入：index 的 unique 非布尔 → 报出且含探针名 + unique', () => {
  const p = indexProblems([dirtyIndexUnique])
  ok(has(p, P_IDX) && has(p, 'unique'), `没报出 unique 非布尔：${JSON.stringify(p)}`)
})
t('注入：columnExtra 缺 docRef → 报出且含探针名 + docRef', () => {
  const p = columnExtraProblems([dirtyExtraNoRef])
  ok(has(p, P_EXTRA) && has(p, 'docRef'), `没报出缺 docRef：${JSON.stringify(p)}`)
})
t('注入：table 只给 5 条 → 报出且提到 43', () => {
  const p = tableProblems(TABLE_LEDGER.slice(0, 5), EXTRA_TABLES)
  ok(p.length > 0, '逻辑表数不足没被报出')
  ok(has(p, '43'), `报错信息没提到 43：${JSON.stringify(p)}`)
})
t('注入：table 重名 → 报出且提到重复', () => {
  const p = tableProblems([...TABLE_LEDGER, { ...TABLE_LEDGER[0] }], EXTRA_TABLES)
  ok(has(p, '重复'), `重名没被报出：${JSON.stringify(p)}`)
})
t('注入：43 的"多"一侧 → 44 条 logical 也要报（放宽成 >= 即红）', () => {
  const p = tableProblems([...TABLE_LEDGER, { name: 'zzz_probe_44', logical: true, mvp: false, docRef: '§x' }], EXTRA_TABLES)
  ok(has(p, '44'), `44 条 logical 没被报出：${JSON.stringify(p)}`)
})
t('注入：29 的"多"一侧 → 30 条 mvp 也要报', () => {
  const p = tableProblems([...TABLE_LEDGER, { name: 'zzz_probe_30', logical: false, mvp: true, docRef: '§x' }], EXTRA_TABLES)
  ok(has(p, '30'), `30 条 ★ 没被报出：${JSON.stringify(p)}`)
})

t('汇总：registryProblems() 对真实登记返回 []', () => {
  eq(registryProblems(), [], 'registryProblems()')
})
t('组合不变式：五类拼接 == registryProblems()（真实登记）', () => {
  const composed = [
    ...enumProblems(SNAP.enums), ...constraintProblems(SNAP.constraints), ...indexProblems(SNAP.indexes),
    ...columnExtraProblems(SNAP.extraColumns), ...tableProblems(SNAP.tables, SNAP.extras),
  ]
  eq(composed, registryProblems(), '五类拼接 vs 汇总')
})
t('组合不变式：五类都注入脏数据时，拼接 == 汇总（汇总漏一类即红）', () => {
  const dirty = {
    enums: [dirtyEnumNoReason],
    constraints: [dirtyConstraintKind],
    indexes: [dirtyIndexUnique],
    extraColumns: [dirtyExtraNoRef],
    tables: TABLE_LEDGER.slice(0, 5),
    extras: EXTRA_TABLES,
  }
  const composed = [
    ...enumProblems(dirty.enums), ...constraintProblems(dirty.constraints), ...indexProblems(dirty.indexes),
    ...columnExtraProblems(dirty.extraColumns), ...tableProblems(dirty.tables, dirty.extras),
  ]
  ok(composed.length >= 5, `五类脏数据只产生 ${composed.length} 条问题，覆盖不全`)
  eq(composed, registryProblems(dirty), '五类拼接 vs 汇总（脏数据）')
})
t('汇总能定位 enums 类（注入脏 enum → 结果含探针名）', () => {
  ok(has(registryProblems({ enums: [dirtyEnumNoReason] }), P_ENUM), '汇总没带上 enums 类')
})
t('汇总能定位 constraints 类', () => {
  ok(has(registryProblems({ constraints: [dirtyConstraintKind] }), P_CONS), '汇总没带上 constraints 类')
})
t('汇总能定位 indexes 类', () => {
  ok(has(registryProblems({ indexes: [dirtyIndexUnique] }), P_IDX), '汇总没带上 indexes 类')
})
t('汇总能定位 extraColumns 类', () => {
  ok(has(registryProblems({ extraColumns: [dirtyExtraNoRef] }), P_EXTRA), '汇总没带上 extraColumns 类')
})
t('汇总能定位 tables 类', () => {
  ok(has(registryProblems({ tables: TABLE_LEDGER.slice(0, 5), extras: EXTRA_TABLES }), '43'), '汇总没带上 tables 类')
})
t('汇总：串味检测有效（同一列进枚举与约束）→ 报出', () => {
  const p = registryProblems({ constraints: [{ table: 'outbox', column: 'status', kind: 'not_null', docRef: '§9.2', reason: 'x' }] })
  ok(has(p, '同时被登记'), `串味没被报出：${JSON.stringify(p)}`)
})
t('反空转：把脏 enum 塞进真实 ENUM_OWN，registryProblems() 必须报出（缺省路径不得被改空）', () => {
  ENUM_OWN.push(dirtyEnumNoReason)
  let p
  try { p = registryProblems() } finally { ENUM_OWN.pop() }
  ok(has(p, P_ENUM), `缺省路径没读到真实 ENUM_OWN：${JSON.stringify(p)}`)
  eq(registryProblems(), [], '清理后应恢复干净')
})
t('反空转：把脏 index 塞进真实 INDEX_OWN，registryProblems() 必须报出', () => {
  INDEX_OWN.push(dirtyIndexUnique)
  let p
  try { p = registryProblems() } finally { INDEX_OWN.pop() }
  ok(has(p, P_IDX), `缺省路径没读到真实 INDEX_OWN：${JSON.stringify(p)}`)
  eq(registryProblems(), [], '清理后应恢复干净')
})
/**
 * 注入自测必须同时用两类数据：
 *   · 合成探针行（zzz_probe_*）—— 证明"函数真的在看传入内容"，防固定串；
 *   · 真实行 + 真实表名     —— 证明"函数真的在看真实登记"，防"按真实表名过滤"。
 */
const realEnumRow = ENUM_OWN.find((e) => e.table === 'outbox' && e.column === 'status') || ENUM_OWN[0]
const realEnumKey = `${realEnumRow.table}.${realEnumRow.column}`

t('反空转（真实行）：真实登记 + 缺 reason → 单类函数的报错串含真实表名', () => {
  ENUM_OWN.push({ ...realEnumRow, reason: '' })
  let p
  try { p = enumProblems(ENUM_OWN) } finally { ENUM_OWN.pop() }
  ok(has(p, realEnumKey), `报错串里没有真实表名 ${realEnumKey}（可能按真实名过滤）：${JSON.stringify(p)}`)
  eq(enumProblems(ENUM_OWN), [], '清理后单类检查应恢复为空')
})
t('反空转（真实行经汇总）：真实登记 + 缺 reason → registryProblems() 的报错串含真实表名', () => {
  ENUM_OWN.push({ ...realEnumRow, reason: '' })
  let p
  try { p = registryProblems() } finally { ENUM_OWN.pop() }
  ok(has(p, realEnumKey), `汇总的报错串里没有真实表名 ${realEnumKey}：${JSON.stringify(p)}`)
  eq(registryProblems(), [], '清理后汇总应恢复为空')
})
t('注入：29 的"少"一侧 → 28 条 mvp 也要报（放宽成 > 即红）', () => {
  const T28 = TABLE_LEDGER.map((x) => (x.mvp && x.name === 'memories' ? { ...x, mvp: false } : x))
  ok(T28.length === TABLE_LEDGER.length, '构造时不应改变数组长度')
  const p = tableProblems(T28, EXTRA_TABLES)
  ok(has(p, '28'), `28 条 ★ 没被报出：${JSON.stringify(p)}`)
})
t('注入：43 的"少"一侧（保留行、只翻 logical）→ 42 条 logical 也要报', () => {
  const T42 = TABLE_LEDGER.map((x) => (x.logical && x.name === 'memories' ? { ...x, logical: false } : x))
  ok(T42.length === TABLE_LEDGER.length, '构造时不应改变数组长度')
  const p = tableProblems(T42, EXTRA_TABLES)
  ok(has(p, '42'), `42 条 logical 没被报出：${JSON.stringify(p)}`)
})
t('唯一守卫：ENUM_OWN / COLUMN_EXTRA_OWN / INDEX_OWN 每条都有 reason 或 docRef', () => {
  const noReason = ENUM_OWN.filter((e) => !e.reason).map((e) => `${e.table}.${e.column}`)
  ok(noReason.length === 0, `ENUM_OWN 缺 reason：${noReason.join(',')}`)
  const noRef = COLUMN_EXTRA_OWN.filter((c) => !c.docRef).map((c) => `${c.table}.${c.column}`)
  ok(noRef.length === 0, `COLUMN_EXTRA_OWN 缺 docRef：${noRef.join(',')}`)
  const idxNoReason = INDEX_OWN.filter((i) => !i.reason).map((i) => `${i.table}.${i.columns.join(',')}`)
  ok(idxNoReason.length === 0, `INDEX_OWN 缺 reason：${idxNoReason.join(',')}`)
})
t('唯一守卫：docDefined ⊆ values 且 docDefined 不得覆盖全部取值', () => {
  const bad = []
  for (const e of ENUM_OWN) {
    if (!e.docDefined) continue
    const out = e.docDefined.filter((v) => !e.values.includes(v))
    if (out.length) bad.push(`${e.table}.${e.column} 的 docDefined 越界：${out.join(',')}`)
    if (e.docDefined.length >= e.values.length) bad.push(`${e.table}.${e.column} 的 docDefined 覆盖了全部取值（等于没有自设取值）`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('说明文件仍在（.md 只作人读说明，权威是 registry.js）', () => {
  for (const f of ['registry.js', 'schema-extra-columns.md', 'schema-extra-constraints.md']) {
    ok(fs.existsSync(path.join(CORE, f)), `缺少 ${f}`)
  }
})
t('防编造：audit_logs.detail 的 512 上限有"兜底"理由说明（登记给的理由必须落在 DDL 注释里）', () => {
  const line = SQL.split(/\r?\n/).find((l) => /length\(detail\) <= (\d+)/.test(l))
  ok(line, '找不到 audit_logs.detail 的长度上限')
  const cap = Number(line.match(/length\(detail\) <= (\d+)/)[1])
  eq(cap, 512, '上限值')
  const ctx = SQL.slice(Math.max(0, SQL.indexOf(line) - 400), SQL.indexOf(line))
  ok(/兜底/.test(ctx) && /不得存正文/.test(ctx), '512 上限既无文档出处也无理由说明（§10.4/§10.5 只要求"不得存正文"）')
})

/* ══════════════════════════ §4.5 五个枚举：DDL CHECK 双向 ══════════════════════════ */
section = '§4.5 DDL 枚举双向'
console.log('\n── §4.5 / §4.2 memories 五个枚举（DDL CHECK 与常量都双向）')
const FIVE_ENUMS = [
  ['status', [...C.STATUS_VALUES], D.docStatus, '§4.5'],
  ['epistemic_status', [...C.EPISTEMIC_VALUES], D.docEpistemic, '§4.5'],
  ['origin', [...C.ORIGIN_VALUES], D.docOrigin, '§5.4'],
  ['memory_type', [...C.MEMORY_TYPES], Object.keys(D.docH), '§5.3 半衰期表'],
  ['sensitivity', [...C.SENSITIVITY_VALUES], D.docSensitivity, '§10.1'],
]
for (const [col, constVals, docVals, sec] of FIVE_ENUMS) {
  t(`memories.${col}：DDL CHECK 与常量都必须与 ${sec} 双向集合相等（少一个多一个都红）`, () => {
    const e = enumOf('memories', col)
    ok(e, `memories.${col} 没有封闭枚举 CHECK`)
    sameSet(e.values, docVals, `${col} 的 DDL CHECK vs ${sec}`)
    sameSet(constVals, docVals, `${col} 的 constants vs ${sec}`)
    eq(e.values.length, docVals.length, `${col} 的取值个数（DDL vs ${sec}）`)
  })
}

/* ══════════════════════════ §4.5 / §10.4 终态只能显式离开 ══════════════════════════ */
section = '§4.5 终态'
console.log('\n── §4.5 / §10.4 deleted / superseded 只能显式离开')
t('§4.5 / §10.4 deleted 只能走删除作业：任何时间、访问字段都不能把它改回去', () => {
  const fresh = { createdAt: iso(NOW - DAY), lastUserAccessedAt: iso(NOW - DAY), lastReinforcedAt: iso(NOW - DAY), lastRecalledAt: iso(NOW - DAY), lastAccessAt: iso(NOW - DAY) }
  eq(C.lifecycleState({ status: 'deleted', ...fresh }, NOW), 'deleted', 'deleted + 全部新时间 → 应仍为 deleted')
  eq(C.lifecycleState({ status: 'deleted', createdAt: iso(NOW - 500 * DAY) }, NOW), 'deleted', 'deleted + 极旧时间 → 应仍为 deleted')
})
t('§4.5 superseded 是独立分支：时间推进与访问都不得改变它', () => {
  const fresh = { createdAt: iso(NOW - DAY), lastUserAccessedAt: iso(NOW - DAY), lastReinforcedAt: iso(NOW - DAY) }
  eq(C.lifecycleState({ status: 'superseded', ...fresh }, NOW), 'superseded', 'superseded + 新时间 → 应仍为 superseded')
  eq(C.lifecycleState({ status: 'superseded', createdAt: iso(NOW - 500 * DAY) }, NOW), 'superseded', 'superseded + 极旧时间 → 应仍为 superseded')
})

/* ══════════════════════════ §4.5 deleted 必须经由删除作业（双层） ══════════════════════════ */
section = '§4.5 删除作业强制'
console.log('\n── §4.5 `deleted` 必须经由 deletion_jobs（DB 触发器 + 代码守卫两层）')
const db3 = new DatabaseSync(':memory:')
db3.exec(SQL)
const insDb3 = (table, row) => db3.exec(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map((k) => q(row[k])).join(',')})`)
const newMem3 = (over = {}) => {
  const id = `m3-${(seq += 1)}`
  const row = { id, memory_type: 'episodic', gist: 'g', created_at: iso(NOW), status: 'active', ...over }
  insDb3('memories', row)
  return id
}

t('§4.5 触发器：没有 deletion_jobs 时直接 UPDATE status=deleted 必须被拒', () => {
  const id = newMem3()
  let msg = '（没有抛错）'
  try { db3.exec(`UPDATE memories SET status = 'deleted' WHERE id = ${q(id)}`) } catch (e) { msg = String(e.message) }
  ok(/MIND_DELETED_REQUIRES_JOB/.test(msg), `未触发拦截：${msg}`)
})
t('§4.5 代码守卫：markDeleted 无作业 → POLICY_DENIED', () => {
  const id = newMem3()
  let err = null
  try { M.markDeleted(db3, id) } catch (e) { err = e }
  ok(err, 'markDeleted 没有抛错')
  eq(err.code, 'POLICY_DENIED', '错误码')
})
t('§4.5 有 deletion_jobs 时 markDeleted 成功且写入 status=deleted', () => {
  const id = newMem3()
  insDb3('deletion_jobs', { id: `job-${(seq += 1)}`, target_type: 'memory', target_id: id, status: 'completed', created_at: iso(NOW) })
  const r = M.markDeleted(db3, id)
  eq(r.status, 'deleted', '返回值 status')
  eq(db3.prepare('SELECT status FROM memories WHERE id = ?').get(id).status, 'deleted', '库内 status')
})
t('§4.5 DDL：触发器 trg_memories_deleted_requires_job 存在且 WHEN 子句正确', () => {
  const i = SQL.indexOf('trg_memories_deleted_requires_job')
  ok(i >= 0, 'schema.sql 里没有 trg_memories_deleted_requires_job')
  const block = SQL.slice(i, SQL.indexOf('END;', i) + 4)
  ok(/BEFORE\s+UPDATE\s+OF\s+status/i.test(block), '不是 BEFORE UPDATE OF status 触发器')
  ok(/NEW\.status\s*=\s*'deleted'/.test(block), "WHEN 子句缺 NEW.status = 'deleted'")
  ok(/deletion_jobs/.test(block), 'WHEN 子句没查 deletion_jobs')
  ok(/RAISE\s*\(\s*ABORT/.test(block), '没有 RAISE(ABORT)')
})

/* ══════════════════════════ §10.4（P1-5）引用计数：删边不删对端 ══════════════════════════ */
section = '§10.4 引用计数'
console.log('\n── §10.4 删边不删对端（引用计数）')
const rel3 = (from, to) => insDb3('memory_relations', { id: `rel-${(seq += 1)}`, from_memory_id: from, to_memory_id: to, relation: 'supports', created_at: iso(NOW) })

t('§10.4 refcountOf：无边 0 / 一条边 1 / 两条边 2', () => {
  const a = newMem3()
  const b = newMem3()
  const c = newMem3()
  const d = newMem3()
  eq(M.refcountOf(db3, d), 0, '无边')
  rel3(a, b)
  eq(M.refcountOf(db3, a), 1, 'A 一条边')
  eq(M.refcountOf(db3, b), 1, 'B 一条边')
  rel3(c, b)
  eq(M.refcountOf(db3, b), 2, 'B 两条边')
})
t('§10.4 deleteRelationsWithRefcount：边随记忆删除，对端剩余引用数下降，但**不删对端**', () => {
  const a = newMem3()
  const b = newMem3()
  const c = newMem3()
  rel3(a, b)
  rel3(c, b)
  const r = M.deleteRelationsWithRefcount(db3, a)
  eq(r.deletedEdges, 1, '删掉的边数')
  const peerB = r.peers.find((x) => x.id === b)
  ok(peerB, `peers 里没有 B：${JSON.stringify(r.peers)}`)
  eq(peerB.refcount, 1, 'B 的剩余引用数（2 → 1）')
  eq(r.orphanPeers, [], 'B 还有别的边，不该进孤儿')
  ok(db3.prepare('SELECT 1 FROM memories WHERE id = ?').get(b), '对端记忆被误删了')
})
t('§10.4 反向：对端只剩这条边时进 orphanPeers，但**仍然不删**', () => {
  const d = newMem3()
  const e = newMem3()
  rel3(d, e)
  const r = M.deleteRelationsWithRefcount(db3, d)
  eq(r.deletedEdges, 1, '删掉的边数')
  sameSet(r.orphanPeers, [e], '孤儿清单')
  ok(db3.prepare('SELECT 1 FROM memories WHERE id = ?').get(e), '孤儿记忆被擅自删除了')
})

/* ══════════════════════════ §12.2 评测目标 ══════════════════════════ */
section = '§12.2 评测目标'
console.log('\n── §12.2 620/714 目标（分子分母分别钉死）')
const s122 = docSection(/^### 12\.2 /, /^### 12\.2\.1 /)
const target = (() => {
  const m = s122.match(/≥(\d+)\/(\d+)（([\d.]+)%）/)
  if (!m) throw new Error('§12.2 找不到 ≥N/M（x%） 形式的验收目标')
  return { num: Number(m[1]), den: Number(m[2]), pct: Number(m[3]) }
})()
t('§12.2 目标的分子/分母/百分比自洽（文档）', () => {
  eq(target.num, 620, '§12.2 分子')
  eq(target.den, 714, '§12.2 分母')
  close(Math.round((target.num / target.den) * 1000) / 10, target.pct, 1e-9, '文档给的百分比与分子分母自洽')
})
t('§12.2 EVAL_TARGET.datasetSize = 714', () => {
  close(C.EVAL_TARGET.datasetSize, target.den, 0, 'datasetSize')
})
t('§12.2 EVAL_TARGET.recallTarget 的分子 = 620（分母独立钉死，改 621 必红）', () => {
  close(C.EVAL_TARGET.recallTarget * target.den, target.num, 1e-9, 'recallTarget×714 应等于分子')
  eq(C.EVAL_TARGET.recallTarget, target.num / target.den, 'recallTarget 与 620/714 精确相等')
})
t('§12.2 EVAL_TARGET.topK = 5（与 §11 experiment_a 的 topK 交叉）', () => {
  close(C.EVAL_TARGET.topK, 5, 0, 'EVAL_TARGET.topK')
})
/* ══════════════════════════ 交叉锚：同一数字两处都解析、再与实现比 ══════════════════════════ */
section = '交叉锚 §5.6.2 × §11'
console.log('\n── 交叉锚：§5.6.2 / §5.6.1 / §5.3 / §5.1 / §5.7 ↔ §11 ↔ 实现')

const s11 = docSection(/^## 11\. /, /^## 12\. /)
const p11 = {}
for (const c of cellRows(s11)) {
  const k = unq(c[0])
  if (k && c[1] !== undefined) p11[k] = c[1]
}
const p11num = (key, name) => {
  const cell = p11[key]
  if (!cell) throw new Error(`§11 缺少参数行「${key}」`)
  const m = cell.match(new RegExp(`(?:^|[\\s\`{（(,，])${reEsc(name)}\\s*[=:]\\s*([\\d.]+)`))
  if (!m) throw new Error(`§11「${key}」行里找不到 ${name}`)
  return Number(m[1])
}
const s562 = docSection(/^#### 5\.6\.2 /, /^#### /)
const tbl562 = (name) => {
  const r = cellRows(s562).find((c) => unq(c[0]) === name)
  if (!r) throw new Error(`§5.6.2 概念表缺 ${name}`)
  return num(r[2])
}
const adm562 = (() => {
  const m = s562.match(/max\(\s*([\d.]+)\s*·\s*top1_rel_norm\s*,\s*([\d.]+)\s*\)/)
  if (!m) throw new Error('§5.6.2 找不到 admitted(m) 代码块里的门槛数字')
  return { minRel: Number(m[1]), absFloor: Number(m[2]) }
})()
const k562 = Number(grab(/k = (\d+)（常数/, s562, '§5.6.2 ① k=60'))
const finalMin562 = Number(grab(/finalMin\(([\d.]+)\)/, s562, '§5.6.2 ⑧ finalMin(0.25)'))
const mmr562 = Number(grab(/λ=([\d.]+)/, s562, '§5.6.2 ⑥ λ=0.7'))
// 只取 ⑤ 复合分那一段（§5.6.2 后面还有一条 v3.2.6 笔误说明里也出现 0.30·rel_norm，不能算进权重表）
const w562parse = (() => {
  const lines = s562.split('\n')
  const a = lines.findIndex((l) => l.includes('⑤ 复合分'))
  if (a < 0) throw new Error('§5.6.2 找不到 ⑤ 复合分行')
  const buf = [lines[a]]
  for (let i = a + 1; i < lines.length && lines[i].trim().startsWith('+'); i += 1) buf.push(lines[i])
  const seg = buf.join('\n')
  const ms = [...seg.matchAll(/([\d.]+)·(rel_norm|retention_factor|I|mood_congruence|time_fit)/g)]
  return { values: ms.map((m) => Number(m[1])), names: ms.map((m) => m[2]) }
})()
const w562 = w562parse.values
const w562names = w562parse.names
const algo562 = grab(/本版：`([a-z0-9-]+)`/, s562, '§5.6.2 algorithmVersion')

t('交叉锚 absFloor：§5.6.2 概念表 = §5.6.2 admitted 块 = §11 = 实现（改任一处必红）', () => {
  eq(tbl562('absFloor'), adm562.absFloor, '§5.6.2 概念表 vs admitted 块')
  eq(p11num('memory.retrieval', 'absFloor'), adm562.absFloor, '§11 vs §5.6.2')
  eq(getParam('memory.retrieval').absFloor, adm562.absFloor, '实现 memory.retrieval.absFloor vs §5.6.2')
  eq(C.ADMIT.absFloor, adm562.absFloor, 'constants.ADMIT.absFloor vs §5.6.2')
})
t('交叉锚 minRel：§5.6.2 概念表 = §5.6.2 admitted 块 = §11 = 实现', () => {
  eq(tbl562('minRel'), adm562.minRel, '§5.6.2 概念表 vs admitted 块')
  eq(p11num('memory.retrieval', 'minRel'), adm562.minRel, '§11 vs §5.6.2')
  eq(getParam('memory.retrieval').minRel, adm562.minRel, '实现 memory.retrieval.minRel vs §5.6.2')
  eq(C.ADMIT.minRel, adm562.minRel, 'constants.ADMIT.minRel vs §5.6.2')
})
t('交叉锚 finalMin：§5.6.2 ⑧ = §11 = 实现', () => {
  eq(p11num('memory.retrieval', 'finalMin'), finalMin562, '§11 vs §5.6.2 ⑧')
  eq(getParam('memory.retrieval').finalMin, finalMin562, '实现 finalMin vs §5.6.2')
})
t('交叉锚 mmrLambda：§5.6.2 ⑥ = §11 = 实现', () => {
  eq(p11num('memory.retrieval', 'mmrλ'), mmr562, '§11 vs §5.6.2 ⑥')
  eq(getParam('memory.retrieval').mmrLambda, mmr562, '实现 mmrLambda vs §5.6.2')
  eq(C.ADMIT.mmrLambda, mmr562, 'constants.ADMIT.mmrLambda vs §5.6.2')
})
t('交叉锚 rrfK：§5.6.2 ① = §11 = 实现，且 algorithmVersion 与 §5.6.2 逐字一致', () => {
  eq(p11num('memory.retrieval', 'rrfK'), k562, '§11 rrfK vs §5.6.2 k')
  eq(getParam('memory.retrieval').rrfK, k562, '实现 rrfK vs §5.6.2')
  eq(C.RECALL.rrfK, k562, 'constants.RECALL.rrfK vs §5.6.2')
  eq(C.ALGORITHM_VERSION, algo562, 'algorithmVersion 必须与 §5.6.2 的版本串逐字相同')
})
t('交叉锚 topK：§11 retrieval = §11 experiment_a = 实现', () => {
  const a = p11num('memory.retrieval', 'topK')
  eq(p11num('evaluation.experiment_a', 'topK'), a, '§11 两处 topK')
  eq(getParam('memory.retrieval').topK, a, '实现 memory.retrieval.topK vs §11')
  eq(C.ADMIT.topK, a, 'constants.ADMIT.topK vs §11')
})
t('交叉锚 graphHops：§11 = 实现（G 路默认关闭，与 §5.6.1 的 0.6 权重并存）', () => {
  const v = p11num('memory.retrieval', 'graphHops')
  eq(getParam('memory.retrieval').graphHops, v, '实现 graphHops vs §11')
  eq(C.ADMIT.graphHops, v, 'constants.ADMIT.graphHops vs §11')
})
t('交叉锚 打分权重：§5.6.2 与 §11 的 5 个数值相同（多重集），实现按 §11 参数键逐项一致', () => {
  const order = ['rel', 'retention_factor', 'I', 'moodFit', 'timeFit'] // §11 的参数键名
  const from11 = order.map((n) => p11num('memory.scoring.weights', n))
  eq(w562.length, 5, '§5.6.2 ⑤ 应解析出 5 个权重')
  eq([...w562].sort(), [...from11].sort(), '§5.6.2 ⑤ 的数值多重集 vs §11（两侧名字不同，见 A1，不比对名字）')
  eq(order.map((n) => C.SCORING_WEIGHTS[n]), from11, 'constants.SCORING_WEIGHTS 按 §11 键逐项 vs §11')
  close(from11.reduce((s, v) => s + v, 0), 1, 1e-9, '五权重之和')
})
t('§11 与 §5.6.2 是两套特征名，两侧必须都在（缺一处即红，防单方面抹平）', () => {
  const cell = p11['memory.scoring.weights'] || ''
  ok(/moodFit/.test(cell), '§11 参数键里应有 moodFit')
  ok(/timeFit/.test(cell), '§11 参数键里应有 timeFit')
  ok(w562names.includes('mood_congruence'), '§5.6.2 公式里应有 mood_congruence')
  ok(w562names.includes('time_fit'), '§5.6.2 公式里应有 time_fit')
  // 不比对两者名字是否相同：文档未裁决（A1），实现跟随 §11 参数键
})
t('§11/§5.6.2 的命名冲突必须记录在 doc-ambiguities.md A1（含两侧原文与§引用）', () => {
  const AMB = fs.readFileSync(path.join(CORE, 'doc-ambiguities.md'), 'utf8')
  const i = AMB.search(/^### A1\./m)
  ok(i >= 0, 'doc-ambiguities.md 缺少 A1 条（冲突被抹平或没记录）')
  const rest = AMB.slice(i + 3)
  const j = rest.search(/^### /m)
  const block = rest.slice(0, j < 0 ? undefined : j)
  ok(/§11/.test(block) && /§5\.6\.2/.test(block), 'A1 必须同时引用 §11 与 §5.6.2')
  ok(/moodFit/.test(block) && /mood_congruence/.test(block), 'A1 必须写出两侧原文')
  ok(/裁决/.test(block), 'A1 必须标明这是待裁决项，不能只描述现状')
})
/**
 * 取文档里某一小节（**含其所有子节**）的原文切片；章节号如 §5.6.2 / §11 / §9.1。
 *
 * 原来的结束锚是"下一个 hash 数 ≤ 本节的标题"，等价于**按标题层级**判兄弟节。这在 v3.2.6 成立，
 * 但文档里有 3 处子节是**和父节同级**写的（其余子节都规规矩矩用 `#### x.y.z`）：
 *   · `### 9.1.1`（v3.2.7 新增的 `memory.maintain` 契约）
 *   · `### 12.2.1 … ### 12.2.4`
 * 用层级判会把它们当兄弟切掉 → §9.1 的 `RequestMeta`、`24 工具 → 13 方法映射`、`对外暴露方法`
 * 这些正文全部落到节外（实测：待批台账 `P6-TOOL-METHOD-MAP` 的 docAnchor「24 工具」被判"不在 §9.1 内"）。
 * 改为**按编号**判边界：`<num>.` 开头的标题仍属本节，其余标题才算下一个小节。
 * 对已用 `####` 写子节的章节（§5.6 / §10.1 等）结果与旧实现完全一致。
 */
function sectionTextByRef(ref) {
  const num = String(ref).replace('§', '')
  const startRe = new RegExp(`^#{2,4}\\s+${reEsc(num)}\\.?(?:\\s|$)`)
  const lines = DOC.split(/\r?\n/)
  const i = lines.findIndex((l) => startRe.test(l))
  if (i < 0) return null
  const out = [lines[i]]
  for (let j = i + 1; j < lines.length; j += 1) {
    const hm = /^#{2,4}\s+(\S+)/.exec(lines[j])
    if (hm && !hm[1].replace(/\.$/, '').startsWith(`${num}.`)) break
    out.push(lines[j])
  }
  return out.join('\n')
}

/* ══════════════════════════ 静态哨兵：死 import / 静默 catch（不依赖运行） ══════════════════════════ */
section = '静态哨兵'
console.log('\n── 静态哨兵（不依赖运行）：死 import / 静默 catch')

/** 去掉注释与字符串（保留模板插值内容）——"这个名字到底被用了几次"必须按代码算，不能按注释算 */
function stripForCount(src) {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i += 1; continue }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; continue }
    if (c === '"' || c === "'") {
      const q = c
      i += 1
      while (i < n && src[i] !== q) { if (src[i] === '\\') i += 1; i += 1 }
      i += 1
      out += ' '
      continue
    }
    if (c === '`') {
      i += 1
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '$' && src[i + 1] === '{') {
          i += 2
          const start = i
          let depth = 1
          while (i < n && depth > 0) { if (src[i] === '{') depth += 1; else if (src[i] === '}') depth -= 1; i += 1 }
          out += ` ${src.slice(start, i - 1)} `
          continue
        }
        i += 1
      }
      i += 1
      continue
    }
    out += c
    i += 1
  }
  return out
}

const CORE_FILES = fs.readdirSync(CORE).filter((f) => f.endsWith('.js'))
const CORE_SRC = new Map(CORE_FILES.map((f) => [f, fs.readFileSync(path.join(CORE, f), 'utf8')]))

/**
 * 哨兵必须**可注入扫描根**：否则"扫不到任何东西"会伪装成"代码干净"。
 * （历史同型三次：freeDims 恒空 → S7 整块不执行；recall 夹具无候选 → 4 条断言空跑；扫描根为空 → 全绿。）
 * 规则：任何依赖集合的判据，都要有一条"集合非空"的前提断言，且该前提本身可被注入破坏。
 */
function scanDeadImports({ files = CORE_FILES } = {}) {
  const dead = []
  let imports = 0
  let filesScanned = 0
  for (const f of files) {
    const src = CORE_SRC.get(f)
    if (src === undefined) continue
    filesScanned += 1
    const stripped = stripForCount(src)
    const names = []
    for (const m of src.matchAll(/import\s+(?:[\w$]+\s*,\s*)?\{([^}]+)\}\s*from\s*['"][^'"]+['"]/g)) {
      for (const part of m[1].split(',')) {
        const tx = part.trim()
        if (tx) names.push(tx.split(/\s+as\s+/).pop().trim())
      }
    }
    for (const name of names) {
      imports += 1
      const re = new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
      const count = (stripped.match(re) || []).length
      if (count <= 1) dead.push(`${f}:${name}`) // 只剩 import 那一处
    }
  }
  return { ok: filesScanned > 0 && dead.length === 0, dead, files: filesScanned, imports }
}

function scanSilentCatches({ files = CORE_FILES } = {}) {
  const silent = []
  let scanned = 0
  let empty = 0
  for (const f of files) {
    const src = CORE_SRC.get(f)
    if (src === undefined) continue
    const lines = src.split(/\r?\n/)
    for (const m of src.matchAll(/catch\s*(?:\([^)]*\))?\s*\{/g)) {
      scanned += 1
      const open = m.index + m[0].length - 1
      let depth = 1
      let i = open + 1
      let body = ''
      while (i < src.length) {
        const c = src[i]
        if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i += 1; continue }
        if (c === '/' && src[i + 1] === '*') { const s0 = i; i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; body += src.slice(s0, i); continue }
        if (c === '"' || c === "'" || c === '`') { const q = c; const s0 = i; i += 1; while (i < src.length && src[i] !== q) { if (src[i] === '\\') i += 1; i += 1 } i += 1; body += src.slice(s0, i); continue }
        if (c === '{') { depth += 1; body += c; i += 1; continue }
        if (c === '}') { depth -= 1; if (depth === 0) break; body += c; i += 1; continue }
        body += c
        i += 1
      }
      const codeOnly = stripForCount(body).trim()
      if (codeOnly !== '') continue // 有 return/赋值等实体的 catch 不在本判据范围
      empty += 1
      const lineNo = src.slice(0, m.index).split(/\r?\n/).length
      const hasInnerComment = /\/\/|\/\*/.test(body)
      const above = lines.slice(Math.max(0, lineNo - 4), lineNo - 1).join('\n')
      if (!hasInnerComment && !/\/\/|\/\*/.test(above)) silent.push(`${f}:${lineNo}`)
    }
  }
  return { ok: scanned > 0 && silent.length === 0, silent, scanned, empty }
}

t('STRUCT-NO-DEAD-IMPORT：core/*.js 里不得有"只 import 不调用"的死符号', () => {
  const r = scanDeadImports()
  ok(r.ok, `死 import（只 import 不调用）：${r.dead.join(', ')}`)
})
t('STRUCT-IMPORT-SCAN-NOT-EMPTY：扫描根为空/没解析到 import 时必须报红（防哨兵空转）', () => {
  ok(scanDeadImports({ files: [] }).ok === false, '扫描根为空却仍判 ok —— 哨兵可被"扫不到"伪装成通过')
  ok(scanDeadImports().imports >= 60, `只解析到 ${scanDeadImports().imports} 个具名 import，解析器可能失效（当前 87，阈值留余量）`)
})
t('STRUCT-NO-SILENT-CATCH：每个空 catch 必须在块内或上方 3 行内写明原因', () => {
  const r = scanSilentCatches()
  ok(r.ok, `这些空 catch 没写原因（块内或上方 3 行内无注释）：${r.silent.join(', ')}`)
})
t('STRUCT-CATCH-SCAN-NOT-EMPTY：扫描根为空时必须报红；且必须真的扫到 >=10 个 catch 块', () => {
  ok(scanSilentCatches({ files: [] }).ok === false, '扫描根为空却仍判 ok —— 哨兵可被"扫不到"伪装成通过')
  const r = scanSilentCatches()
  ok(r.scanned >= 10, `只扫到 ${r.scanned} 个 catch 块（>=10 才算扫描器真的在工作）`)
  ok(r.empty >= 5, `只扫到 ${r.empty} 个空 catch（>=5 才算"空 catch 判定"真的在工作）`)
})

/* §6.3 治理②的**静态**一半：差分探针只能证明"这次调用没连带改别维"，
   证明不了"代码里存在推导关系"（那条可能只在下一次读时才生效）——所以再加一条静态扫描 */
const TRAIT_DIMS_FROM_LOCKS = LK.TRAIT_DIMS
/**
 * 只去 **JS 注释**，且**不碰字符串内部**——SQL 里的 `/* … *\/` 是字符串内容，不是注释。
 * （用 `stripCommentsOnly` 会把 `"… WHERE dim='agreeableness' /* warmth *\/"` 里的 warmth 一起删掉，
 *   于是"跨维引用写在 SQL 字符串里"这种靶永远扫不到——又是一次"删太多导致空集"。）
 */
function stripJsComments(src) {
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '"' || c === "'" || c === '`') {
      const q = c
      const s0 = i
      i += 1
      while (i < src.length && src[i] !== q) { if (src[i] === '\\') i += 1; i += 1 }
      i += 1
      out += src.slice(s0, i)
      continue
    }
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i += 1; continue }
    if (c === '/' && d === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; continue }
    out += c
    i += 1
  }
  return out
}
/** 单行规则：这行若在写 traits，是否同时提到"别的维度名" */
function crossDimViolationOfLine(line, lineNo) {
  if (!/\btraits\b/.test(line)) return null
  if (!/(INSERT\s+INTO\s+traits|UPDATE\s+traits|DELETE\s+FROM\s+traits)/i.test(line)) return null
  const written = (line.match(/WHERE\s+dim\s*=\s*['"]([a-z_]+)['"]/i) || [])[1]
  const mentioned = TRAIT_DIMS_FROM_LOCKS.filter((d) => new RegExp(`\\b${d}\\b`).test(line))
  const others = mentioned.filter((d) => d !== written)
  if (others.length === 0) return null
  return { lineNo, written: written ?? null, others }
}
/**
 * 静态扫描（可注入文件集合，便于"扫描根为空"自证）。
 * 只扫**目标表是 traits** 的写语句——否则 `events.js` 里的 `UPDATE memories` 之类会误报淹没判据。
 */
function scanCrossDimWrites({ files = CORE_FILES } = {}) {
  const violations = []
  let sites = 0
  let withLiteralDim = 0
  for (const f of files) {
    const raw = CORE_SRC.get(f)
    if (raw === undefined) continue
    stripJsComments(raw).split(/\r?\n/).forEach((line, idx) => {
      if (!/\btraits\b/.test(line)) return
      if (!/(INSERT\s+INTO\s+traits|UPDATE\s+traits|DELETE\s+FROM\s+traits)/i.test(line)) return
      sites += 1
      if (/WHERE\s+dim\s*=\s*['"][a-z_]+['"]/i.test(line)) withLiteralDim += 1
      const v = crossDimViolationOfLine(line, idx + 1)
      if (v) violations.push(`${f}:${v.lineNo} 写入 ${v.written ?? '(参数化)'}，但同行引用了 [${v.others.join(',')}]`)
    })
  }
  return { ok: sites > 0 && violations.length === 0, violations, sites, withLiteralDim }
}

t('§6.3 治理②静态：写 traits 的语句不得引用其它维度（防"推导关系"藏在下一次读取里）', () => {
  const r = scanCrossDimWrites()
  ok(r.ok, r.violations.join('；'))
})
t('§6.3 治理②静态扫描自证：空扫描根必红、必须扫到 traits 写语句、合成样本必须被判红', () => {
  ok(scanCrossDimWrites({ files: [] }).ok === false, '扫描根为空却判 ok —— 扫描器可被"扫不到"伪装成通过')
  ok(scanCrossDimWrites().sites >= 1, `一处 traits 写语句都没扫到（当前 ${scanCrossDimWrites().sites}）`)
  const bad = crossDimViolationOfLine("db.prepare(\"UPDATE traits SET value = value + 1 WHERE dim = 'agreeableness' /* warmth */\")", 1)
  ok(bad && bad.others.includes('warmth'), '合成样本（写 agreeableness 却引用 warmth）没被判红 —— 规则空转')
  const good = crossDimViolationOfLine("db.prepare('UPDATE traits SET value = ?, updated_at = ? WHERE dim = ?').run(t, at, dim)", 2)
  eq(good, null, '正常的参数化写语句被误判')
})


/** 预留参数白名单（键 → 理由）。registry 若导出 `RESERVED_PARAMS` 就直接用它；现在没有 = 全都要有读取点 */
const RESERVED_PARAMS = REG.RESERVED_PARAMS ?? {}
/**
 * 参数的**反向**检查：`PARAM_DEFAULTS` 里的键有没有任何 `getParam` 读取点。
 * （正向检查只证明"读到的键都在表里"，抓不到"表里有键但没人读"——那是"存在但没生效"的同族。）
 */
function scanUnreadParams({ files = CORE_FILES } = {}) {
  const used = new Set()
  let sites = 0
  for (const f of files) {
    const raw = CORE_SRC.get(f)
    if (raw === undefined) continue
    for (const m of stripJsComments(raw).matchAll(/getParam\(\s*['"]([a-zA-Z0-9_.]+)['"]\s*\)/g)) {
      sites += 1
      used.add(m[1])
    }
  }
  const keys = Object.keys(PARAM_DEFAULTS)
  const unread = keys.filter((k) => !used.has(k) && !Object.hasOwn(RESERVED_PARAMS, k))
  return { ok: files.length > 0 && sites > 0 && unread.length === 0, unread, sites, keys, used: [...used] }
}

t('PARAM-CONSUMED：PARAM_DEFAULTS 的每个参数都必须有 getParam 调用点（或登记为预留参数）', () => {
  const r = scanUnreadParams()
  ok(r.ok, `这些参数没有任何读取点（"有参数但没人读"）：${r.unread.join(', ')}`)
})
t('PARAM-CONSUMED 自证：空扫描根必红、调用点数量达标、预留白名单不得陈旧', () => {
  ok(scanUnreadParams({ files: [] }).ok === false, '扫描根为空却判 ok —— 哨兵可被"扫不到"伪装成通过')
  const r = scanUnreadParams()
  ok(r.sites >= 40, `只扫到 ${r.sites} 个 getParam 调用点（阈值 40，当前 64）`)
  const stale = Object.keys(RESERVED_PARAMS).filter((k) => !r.keys.includes(k) || r.used.includes(k))
  ok(stale.length === 0, `预留白名单陈旧（键不存在，或其实已被读取却没移出）：${stale.join(',')}`)
})

/* ══ 0 调用者哨兵：任何导出都必须有**生产**调用点，或登记为"宿主侧/库函数" ══ */
/**
 * 第八轮 A 组 §18.1（最严重的一条判据缺陷）：
 * 旧口径把 `test/**` 里的引用也算作"调用点" → 20+ 个实现函数靠"在判据里被调用"逃过零调用者检查。
 * **判据调用它 ≠ 生产路径调用它**：后者才是 §2.1 职责表要的接线证据。
 *
 * 新口径（只收生产侧）：
 *   · `core/**`：其它 core 文件 + 本文件内部（扣掉声明/再导出）的引用 —— 算调用点；
 *   · `scripts/**`：构建/运维脚本里的引用 —— 算调用点（脚本是生产侧的宿主）；
 *   · `test/**`：**一律不算**（既不算代码引用，也不算"名字探测"）。
 * 一个导出若只在判据里被调用 → 报"零生产调用者"，只能靠登记豁免：
 *   · 上游台账 `registry.RESERVED_EXPORTS`（core 侧唯一豁免来源）；
 *   · 判据侧补登台账 `RESERVED_EXPORTS_JUDGE`（本文件，带"不得陈旧"的双向锁，
 *     因为 core 侧台账不能由判据改；接线后必须删除，否则红）。
 */
const RESERVED_EXPORTS = REG.RESERVED_EXPORTS ?? {}
const TEST_DIR = path.resolve(CORE, '..', 'test')
const SCRIPTS_DIR = path.resolve(CORE, '..', 'scripts')
/** 读某个目录下全部 .mjs/.js（不存在 → 空表，不抛错；随后有"非空"前提断言兜底） */
function readTree(dir) {
  const out = new Map()
  const walk = (d) => {
    if (!fs.existsSync(d)) return
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.mjs') || e.name.endsWith('.js')) out.set(path.relative(path.resolve(CORE, '..'), p).replace(/\\/g, '/'), fs.readFileSync(p, 'utf8'))
    }
  }
  walk(dir)
  return out
}
const TEST_SRC = readTree(TEST_DIR)
const SCRIPTS_SRC = readTree(SCRIPTS_DIR)
/**
 * 判据侧补登台账（§18.1 加严后必需）。**登记 = 承认当前没人调，不是"已实现好了"**。
 * 为什么在判据侧而不是 core/registry.js：core 是"实现"，改判据的人不许动实现；
 * 上游 `registry.RESERVED_EXPORTS` 才是唯一来源，条目迁过去后这里必须删（否则同一条语义两份来源，rule 18）。
 * 双向锁：登记集合必须**恰好**等于"零生产调用者"集合 —— 少一条（漏登记）或多一条（陈旧/已接线）都红。
 */
/** 判据侧补登台账的两类理由（同一事实只写一份文本，逐条指向它；§18.1 加严后产生） */
const RJ_JUDGE_ONLY = '只在判据里被引用（§18.1：判据里的代码与字符串都不算生产调用点）。登记 = 承认当前没人调，不是「已接线」；接线或上游 registry 登记后必须删除本条'
const RJ_NO_REF = '判据与生产代码都无引用（§18.1 加严后暴露：core 与 scripts 里都没有调用点）。登记 = 承认当前没人调，不是「已接线」；接线或上游 registry 登记后必须删除本条'
const RESERVED_EXPORTS_JUDGE = Object.freeze({
  // ── A. 只在判据里被引用（旧口径把这些当成了调用点 → 本轮 §18.1 修掉的主要对象）──
  'api.js:API_CATALOG': RJ_JUDGE_ONLY,
  'api.js:API_CATALOG_CALLABLE': RJ_JUDGE_ONLY,
  'api.js:API_METHODS': RJ_JUDGE_ONLY,
  'api.js:READONLY_METHODS': RJ_JUDGE_ONLY,
  'archive.js:corruptEntries': RJ_JUDGE_ONLY,
  'archive.js:readArchivedQuote': RJ_JUDGE_ONLY,
  'assembly.js:ASSEMBLY_STEP_COUNT': RJ_JUDGE_ONLY,
  'assembly.js:applyCuts': RJ_JUDGE_ONLY,
  'assembly.js:checkDecl': RJ_JUDGE_ONLY,
  'assembly.js:segmentDecl': RJ_JUDGE_ONLY,
  'cog.js:beliefInjection': RJ_JUDGE_ONLY,
  'cog.js:classifyHorizon': RJ_JUDGE_ONLY,
  'consolidation.js:canReconsolidate': RJ_JUDGE_ONLY,
  'consolidation.js:semanticize': RJ_JUDGE_ONLY,
  'constants.js:AUTH_FAILURE_NO_BODY': RJ_JUDGE_ONLY,
  'constants.js:HABIT_GAIN': RJ_JUDGE_ONLY,
  'constants.js:HIGH_AROUSAL': RJ_JUDGE_ONLY,
  'constants.js:REINFORCE_GAIN': RJ_JUDGE_ONLY,
  'constants.js:REVIEW_DISCOUNT': RJ_JUDGE_ONLY,
  'constants.js:R_FLOOR': RJ_JUDGE_ONLY,
  'constants.js:SPACING_SCALE': RJ_JUDGE_ONLY,
  'constants.js:S_BUMP': RJ_JUDGE_ONLY,
  'constants.js:S_PROTECTION_ALPHA': RJ_JUDGE_ONLY,
  'decay.js:USER_ACCESS_EXTENDS_DECAY': RJ_JUDGE_ONLY,
  'dlcm.js:REBUILD_STEP_LABELS': RJ_JUDGE_ONLY,
  'dlcm.js:segmentTable': RJ_JUDGE_ONLY,
  'epistemic.js:approveEpistemic': RJ_JUDGE_ONLY,
  'errors.js:PENDING_REASONS': RJ_JUDGE_ONLY,
  'errors.js:reasonsOf': RJ_JUDGE_ONLY,
  'eval.js:EVAL_METRIC_REGISTRY': RJ_JUDGE_ONLY,
  'eval.js:EXPERIMENT_B_FLAGS': RJ_JUDGE_ONLY,
  'eval.js:METRICS': RJ_JUDGE_ONLY,
  'eval.js:replayLifecycleStateAt': RJ_JUDGE_ONLY,
  'eval.js:runEvaluation': RJ_JUDGE_ONLY,
  'eval.js:runExperiment': RJ_JUDGE_ONLY,
  'events.js:restore': RJ_JUDGE_ONLY,
  'learn.js:decideDegradation': RJ_JUDGE_ONLY,
  'learn.js:observe': RJ_JUDGE_ONLY,
  'learn.js:stumble': RJ_JUDGE_ONLY,
  'locks.js:changeConstitution': RJ_JUDGE_ONLY,
  'params.js:assertRegistryConsistent': RJ_JUDGE_ONLY,
  'params.js:assertSingleSource': RJ_JUDGE_ONLY,
  'params.js:dumpForStorage': RJ_JUDGE_ONLY,
  'params.js:getAllParams': RJ_JUDGE_ONLY,
  'params.js:loadFromStorage': RJ_JUDGE_ONLY,
  'params.js:paramHistory': RJ_JUDGE_ONLY,
  'params.js:resetParams': RJ_JUDGE_ONLY,
  'params.js:rollbackParam': RJ_JUDGE_ONLY,
  'params.js:setParam': RJ_JUDGE_ONLY,
  'pending.js:DOC_SELF_INCONSISTENCIES': RJ_JUDGE_ONLY,
  'pending.js:anchorMissingIds': RJ_JUDGE_ONLY,
  'pending.js:ledgerProblems': RJ_JUDGE_ONLY,
  'pending.js:overdue': RJ_JUDGE_ONLY,
  'pending.js:ownerBatchOf': RJ_JUDGE_ONLY,
  'pending.js:pendingByBatch': RJ_JUDGE_ONLY,
  'pending.js:pendingById': RJ_JUDGE_ONLY,
  'pending.js:pendingIds': RJ_JUDGE_ONLY,
  'persona.js:addMilestone': RJ_JUDGE_ONLY,
  'persona.js:applyTraitDelta': RJ_JUDGE_ONLY,
  'persona.js:swapValuesRank': RJ_JUDGE_ONLY,
  'recall.js:nextTier': RJ_JUDGE_ONLY,
  'registry.js:APPEND_ONLY_TABLES': RJ_JUDGE_ONLY,
  'registry.js:DOC_DIRECTIONAL_CONFLICTS': RJ_JUDGE_ONLY,
  'registry.js:INFRA_TABLES': RJ_JUDGE_ONLY,
  'registry.js:PUBLIC_METHODS_DECIDED': RJ_JUDGE_ONLY,
  'registry.js:RESERVED_EXPORTS': RJ_JUDGE_ONLY,
  'registry.js:RESERVED_TABLES': RJ_JUDGE_ONLY,
  'registry.js:TRIGGER_OWN': RJ_JUDGE_ONLY,
  'registry.js:UNBUILT_TABLES': RJ_JUDGE_ONLY,
  'registry.js:registryProblems': RJ_JUDGE_ONLY,
  'relation.js:decayRelation': RJ_JUDGE_ONLY,
  'relation.js:relationFallback': RJ_JUDGE_ONLY,
  'security.js:CLOUD_POLICIES': RJ_JUDGE_ONLY,
  'security.js:RECEIPT_STATES': RJ_JUDGE_ONLY,
  'security.js:derive': RJ_JUDGE_ONLY,
  // ── B. 判据与生产代码都无引用（连「名字探测」都没有：纯零调用者）──
  // 注：`channels.js` 里的 bm25Channel / lexicalRank / vectorRank / cosineChannel / graphExpand …
  // 是**同一份实现的别名**（`export const bm25Channel = lexicalChannel`，channels.js 尾部一段），
  // 不是第二份代码：别名名的 refs 天然为 0（声明点自己扣掉），所以必须留登记，删了立刻报孤儿；
  // 与"实现写好没人调"不同，实现本体 lexicalChannel/vectorChannel/graphChannel 有真实调用，别名只是候选命名。
  // 反例（已接线，不得登记）：retrieval.js 的 timeChannel / affectChannel / prospectiveChannel
  // 现由 channels.js 委托调用（T/A/P 三路），已移出本台账，不要再加回。
  'api.js:ERROR_TRIGGERS': RJ_NO_REF,
  'api.js:PARAM_EXTRA_KEYS': RJ_NO_REF,
  'api.js:buildApi': RJ_NO_REF,
  'api.js:createMindApi': RJ_NO_REF,
  'api.js:createRuntime': RJ_NO_REF,
  'api.js:createServices': RJ_NO_REF,
  'assembly.js:BREAKER_POLICY': RJ_NO_REF,
  'assembly.js:CIRCUIT_BREAKER': RJ_NO_REF,
  'assembly.js:CUT_LEVELS': RJ_NO_REF,
  'assembly.js:CUT_PRIORITIES': RJ_NO_REF,
  'assembly.js:CUT_PRIORITY': RJ_NO_REF,
  'assembly.js:CUT_P_LADDER': RJ_NO_REF,
  'assembly.js:assembleForTurn': RJ_NO_REF,
  'assembly.js:continuitySelfCheck': RJ_NO_REF,
  'assembly.js:selfChecks': RJ_NO_REF,
  'channels.js:CHANNEL_HIT_FIELDS': RJ_NO_REF,
  'channels.js:bm25Channel': RJ_NO_REF,
  'channels.js:channelsFor': RJ_NO_REF,
  'channels.js:cosineChannel': RJ_NO_REF,
  'channels.js:cosineTopK': RJ_NO_REF,
  'channels.js:evaluateChannels': RJ_NO_REF,
  'channels.js:expandGraph': RJ_NO_REF,
  'channels.js:graphExpand': RJ_NO_REF,
  'channels.js:graphNeighbors': RJ_NO_REF,
  'channels.js:graphRank': RJ_NO_REF,
  'channels.js:lexicalRank': RJ_NO_REF,
  'channels.js:lexicalSearch': RJ_NO_REF,
  'channels.js:rankVectors': RJ_NO_REF,
  'channels.js:retrieveChannels': RJ_NO_REF,
  'channels.js:searchChannels': RJ_NO_REF,
  'channels.js:searchLexicalChannel': RJ_NO_REF,
  'channels.js:selectChannels': RJ_NO_REF,
  'channels.js:vectorRank': RJ_NO_REF,
  'cog.js:GOAL_HORIZONS': RJ_NO_REF,
  'cog.js:HORIZON_VALUES': RJ_NO_REF,
  'cog.js:addDecision': RJ_NO_REF,
  'cog.js:addPlan': RJ_NO_REF,
  'cog.js:closePlan': RJ_NO_REF,
  'cog.js:completeGoal': RJ_NO_REF,
  'cog.js:createBelief': RJ_NO_REF,
  'cog.js:createGoal': RJ_NO_REF,
  'cog.js:decide': RJ_NO_REF,
  'cog.js:finishGoal': RJ_NO_REF,
  'cog.js:horizonFromDueAt': RJ_NO_REF,
  'cog.js:injectBelief': RJ_NO_REF,
  'cog.js:openGoal': RJ_NO_REF,
  'cog.js:openPlan': RJ_NO_REF,
  'cog.js:recordBelief': RJ_NO_REF,
  'cog.js:retirePlan': RJ_NO_REF,
  'dlcm.js:ANCHOR_SOURCES': RJ_NO_REF,
  'dlcm.js:ESTIMATOR': RJ_NO_REF,
  'dlcm.js:PREFIX_SEGMENTS': RJ_NO_REF,
  'dlcm.js:TAIL_SEGMENTS': RJ_NO_REF,
  'dlcm.js:computeAvailableBudget': RJ_NO_REF,
  'eval.js:filterLossAt5': RJ_NO_REF,
  'eval.js:lifecycleFilterLossAt5': RJ_NO_REF,
  'eval.js:lifecycleFilterLossAtK': RJ_NO_REF,
  'eval.js:recallAt5': RJ_NO_REF,
  'learn.js:AUTO_UPDATE_LEVELS': RJ_NO_REF,
  'learn.js:DEGRADE_RULES': RJ_NO_REF,
  'learn.js:LEARN_PIPELINE': RJ_NO_REF,
  'learn.js:PIPELINE': RJ_NO_REF,
  'learn.js:SAMPLE_STRATA': RJ_NO_REF,
  'learn.js:STRATA': RJ_NO_REF,
  'learn.js:checkDegradation': RJ_NO_REF,
  'learn.js:checkObservation': RJ_NO_REF,
  'learn.js:drawSample': RJ_NO_REF,
  'learn.js:learnSkill': RJ_NO_REF,
  'learn.js:mayAutoUpdate': RJ_NO_REF,
  'learn.js:maybeSolidifySkill': RJ_NO_REF,
  'learn.js:noteStumble': RJ_NO_REF,
  'learn.js:permissionOf': RJ_NO_REF,
  'learn.js:revertLearning': RJ_NO_REF,
  'learn.js:revertSkill': RJ_NO_REF,
  'learn.js:rollbackSkillVersion': RJ_NO_REF,
  'learn.js:runPipeline': RJ_NO_REF,
  'learn.js:sampleSegments': RJ_NO_REF,
  'persona.js:traitOf': RJ_NO_REF,
  'retrieval.js:CHANNEL_IMPL': RJ_NO_REF,
  'retrieval.js:INTENTION_BONUS': RJ_NO_REF,
  'retrieval.js:PIPELINE_ORDER': RJ_NO_REF,
  'retrieval.js:RERANK_FEATURES': RJ_NO_REF,
  // 'retrieval.js:moodCongruenceOf' / 'retrieval.js:timeFitOf' 已删登记：
  // dlcm.js 组装路径改为调用这两个函数（§5.6.2⑤ 复合分的单一来源），已有生产调用点。
  'security.js:AUTH_REASON_TO_CODE': RJ_NO_REF,
  'security.js:authorizeRequest': RJ_NO_REF,
  'security.js:checkAuth': RJ_NO_REF,
  'security.js:cloudPolicyFor': RJ_NO_REF,
  'security.js:configureAuth': RJ_NO_REF,
  'security.js:derivePolicy': RJ_NO_REF,
  'security.js:policyFor': RJ_NO_REF,
  'security.js:setLocalToken': RJ_NO_REF,
  'security.js:withinBackupRetention': RJ_NO_REF,
})
const isReserved = (key) => Object.hasOwn(RESERVED_EXPORTS, key) || Object.hasOwn(RESERVED_EXPORTS_JUDGE, key)

/**
 * 0 调用者哨兵（J-3 补严 + §18.1）。
 *
 * 旧版拿**原始文本**数出现次数 → 注释里提到名字就算"有调用点"（`events.emitOutbox` 就是这样逃掉的）。
 * 新版四条口径：
 *   ① **只数代码**：用 `stripForCount`（去注释、去字符串、保留模板插值）—— 注释与字符串里的名字不算引用；
 *   ② **声明点与引用点分开**：先在定义文件里数"声明/再导出"的次数，再从总命中里扣掉，
 *      不再用 `occurrences - decls` 这种近似（它对 `export { a as b }` 会错）；
 *   ③ **生产侧才算**：`core/**` + `scripts/**`；`test/**` 不参与（§18.1）；
 *   ④ **可注入源码**：便于负向测试（注释/字符串/判据里出现但代码里没有调用 → 必须报孤儿）。
 */
/**
 * 源码切分（J-3）：返回 `{ code, strings }`
 *   · `code`：去注释、去字符串/正则、**保留模板插值**的"纯代码"视图——只有这里出现才算调用点
 *   · `strings`：所有字符串字面量的**内容**——用于识别"名字探测式"引用（内容 == 符号名），
 *     但**注释不算**，`'registry.js:mayWrite'` 这种带前缀的键也不会误当成 `mayWrite` 的引用（要求整串相等）
 * 正则字面量用"前一有意义字符"启发式识别，避免 `/['"]/` 被当成字符串起始把后文吞掉。
 */
function analyzeSource(src) {
  let code = ''
  const strings = []
  let i = 0
  const n = src.length
  let prev = ''
  while (i < n) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i += 1; continue }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; continue }
    if (c === '"' || c === "'") {
      const q = c
      i += 1
      let buf = ''
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { buf += src[i + 1] ?? ''; i += 2; continue }
        buf += src[i]
        i += 1
      }
      i += 1
      strings.push(buf)
      code += ' '
      prev = q
      continue
    }
    if (c === '`') {
      i += 1
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '$' && src[i + 1] === '{') {
          i += 2
          const st = i
          let dep = 1
          while (i < n && dep > 0) { if (src[i] === '{') dep += 1; else if (src[i] === '}') dep -= 1; i += 1 }
          code += ` ${src.slice(st, i - 1)} `
          continue
        }
        i += 1
      }
      i += 1
      prev = '`'
      continue
    }
    if (c === '/' && (!prev || /[=(,:;[!&|?{}+\-*%<>~^]/.test(prev))) {
      i += 1
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '[') { while (i < n && src[i] !== ']') { if (src[i] === '\\') i += 1; i += 1 } i += 1; continue }
        if (src[i] === '/') { i += 1; break }
        if (src[i] === '\n') break
        i += 1
      }
      code += ' '
      prev = '/'
      continue
    }
    code += c
    if (!/\s/.test(c)) prev = c
    i += 1
  }
  return { code, strings }
}
function countNameIn(text, name) {
  const re = new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
  return (text.match(re) || []).length
}
function countDeclsIn(text, name) {
  const esc = name.replace(/\$/g, '\\$')
  const asDecl = (text.match(new RegExp(`^\\s*export\\s+(?:async\\s+)?(?:function|const|let|var|class)\\s+${esc}(?![\\w$])`, 'gm')) || []).length
  const asList = (text.match(new RegExp(`^\\s*export\\s*\\{[^}]*?(?<![\\w$])${esc}(?![\\w$])[^}]*?\\}`, 'gm')) || []).length
  return asDecl + asList
}
function scanOrphanExports({ sources = CORE_SRC, prod = SCRIPTS_SRC, tests = TEST_SRC, files = null } = {}) {
  const fileList = files ?? [...sources.keys()]
  const orphans = []
  const all = []
  const prodRefs = new Map()          // key → 生产侧引用次数（不含声明；用于"台账不得陈旧"）
  const judgeOnly = []                // 只在 test/** 里被引用的导出（信息性清单，进失败消息便于核对）
  const analyzed = new Map()
  for (const [k, v] of sources) analyzed.set(k, analyzeSource(v))
  for (const [k, v] of prod) analyzed.set(`scripts:${k}`, analyzeSource(v))
  const testAnalyzed = (tests instanceof Map ? [...tests.values()] : [...tests]).map((x) => analyzeSource(x))
  // "名字探测式"引用只看生产侧字符串：判据里的字符串同样不算证据（§18.1）
  const allStrings = []
  for (const a of analyzed.values()) allStrings.push(...a.strings)
  const stringSet = new Set(allStrings.map((s) => s.trim()))
  for (const f of fileList) {
    const raw = sources.get(f)
    if (raw === undefined) continue
    const names = new Set()
    for (const m of raw.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1])
    for (const m of raw.matchAll(/^export\s*\{([^}]+)\}/gm)) {
      for (const p of m[1].split(',')) { const t = p.trim().split(/\s+as\s+/).pop().trim(); if (t) names.add(t) }
    }
    for (const name of names) {
      const key = `${f}:${name}`
      all.push(key)
      let refs = 0
      for (const [g, a] of analyzed) {
        if (g === f) continue
        if (g.startsWith('scripts:')) { refs += countNameIn(a.code, name); continue }
        refs += countNameIn(a.code, name)
      }
      const own = analyzed.get(f)
      refs += Math.max(0, countNameIn(own.code, name) - countDeclsIn(own.code, name))
      prodRefs.set(key, refs)
      // "名字探测式"引用：某处字符串字面量**整串等于**该符号名（不算注释，也不算带前缀的登记键）
      const probed = stringSet.has(name)
      const testRefs = testAnalyzed.reduce((n, a) => n + countNameIn(a.code, name), 0)
      if (refs === 0 && testRefs > 0) judgeOnly.push(key)
      if (isReserved(key)) continue
      if (refs === 0 && !probed) orphans.push(key)
    }
  }
  return {
    ok: fileList.length > 0 && all.length > 0 && orphans.length === 0,
    orphans, all, prodRefs, judgeOnly,
  }
}

t('ORPHAN-EXPORTS：core 的每个导出都必须有**生产**调用点，或在 `RESERVED_EXPORTS` 登记为"宿主侧/库函数"', () => {
  const r = scanOrphanExports()
  ok(r.ok, `零生产调用者导出（${r.orphans.length} 个）：${r.orphans.join(', ')}`
    + (r.judgeOnly.length ? `｜只在判据里被引用的（${r.judgeOnly.length} 个，必须登记或接线）：${r.judgeOnly.join(', ')}` : ''))
})
t('ORPHAN-EXPORTS 负向测试：名字只出现在注释/字符串里（代码里没有调用）必须被判为孤儿', () => {
  const fake = new Map([[
    'fake.js',
    [
      'export function ghostSymbol() { return 1 }',
      '// 这里提到 ghostSymbol，但这不是调用点',
      "const s = 'ghostSymbol 也在字符串里'",
      'const t = `模板里的 ghostSymbol 也不是调用`',
    ].join('\n'),
  ]])
  const r = scanOrphanExports({ sources: fake, prod: new Map(), tests: [], files: ['fake.js'] })
  ok(r.orphans.includes('fake.js:ghostSymbol'), `注释/字符串里的名字被当成了调用点：${JSON.stringify(r.orphans)}`)
})
t('ORPHAN-EXPORTS 反向自证（§18.1）：只在 test/** 里被调用的导出，必须判"零生产调用者"', () => {
  // 这是本轮最严重判据缺陷的反向钉：旧口径把判据里的调用算作调用点 → 这里会绿（错）。
  const fake = new Map([['fake3.js', 'export function onlyInJudge() { return 1 }\nexport function wiredInCore() { return 2 }\nconst y = wiredInCore()']])
  const testSrc = ['onlyInJudge()', 'const x = onlyInJudge(1)', 'wiredInCore()'].join('\n')
  const r = scanOrphanExports({ sources: fake, prod: new Map(), tests: [testSrc], files: ['fake3.js'] })
  ok(r.orphans.includes('fake3.js:onlyInJudge'),
    `判据里的调用被当成了生产调用点（§18.1 回归）：${JSON.stringify(r.orphans)}｜应报孤儿：fake3.js:onlyInJudge`)
  ok(r.judgeOnly.includes('fake3.js:onlyInJudge') && !r.judgeOnly.includes('fake3.js:wiredInCore'),
    `"只在判据里被引用"清单必须精确（实得 ${JSON.stringify(r.judgeOnly)}）`)
  // 判据里的字符串同样不算"名字探测"（否则 check('onlyInJudge') 就能豁免）
  const r2 = scanOrphanExports({ sources: fake, prod: new Map(), tests: ["check('onlyInJudge')"], files: ['fake3.js'] })
  ok(r2.orphans.includes('fake3.js:onlyInJudge'), '判据里的字符串被当成了"名字探测"证据')
})
t('ORPHAN-EXPORTS 正向对照：生产侧（core 内部 / scripts）真有调用时不得判孤儿', () => {
  const fake = new Map([[
    'fake2.js',
    ['export function usedSymbol() { return 1 }', 'const v = usedSymbol()', 'export function other() { return 2 }',
      'export function usedByScript() { return 3 }', 'export function other2() { return 4 }'].join('\n'),
  ]])
  const r = scanOrphanExports({
    sources: fake, files: ['fake2.js'],
    prod: new Map([['build.mjs', 'import { usedByScript } from "../core/fake2.js"\nusedByScript()']]),
    tests: [],
  })
  ok(!r.orphans.includes('fake2.js:usedSymbol'), 'core 内部有真实调用却被判孤儿（反向误报）')
  ok(!r.orphans.includes('fake2.js:usedByScript'), 'scripts/** 里的调用必须算生产调用点（否则运维入口被误报）')
  ok(r.orphans.includes('fake2.js:other') && r.orphans.includes('fake2.js:other2'),
    `没被调用的导出没被判孤儿：${JSON.stringify(r.orphans)}`)
})
t('ORPHAN-EXPORTS 自证：空扫描根必红、导出总数达标、两侧白名单都不得陈旧', () => {
  ok(scanOrphanExports({ files: [] }).ok === false, '扫描根为空却判 ok —— 哨兵可被"扫不到"伪装成通过')
  const r = scanOrphanExports()
  ok(r.all.length >= 400, `只枚举到 ${r.all.length} 个导出（<400 说明解析失效）`)
  const stale = Object.keys(RESERVED_EXPORTS).filter((k) => !r.all.includes(k))
  ok(stale.length === 0, `上游白名单陈旧（这些导出已不存在）：${stale.join(',')}`)
  // 判据侧台账"不得陈旧"是**双向**的：键必须还在，且必须仍然零生产调用点（接线后必须删登记）
  const judgeKeys = Object.keys(RESERVED_EXPORTS_JUDGE)
  const missing = judgeKeys.filter((k) => !r.all.includes(k))
  const wired = judgeKeys.filter((k) => r.all.includes(k) && (r.prodRefs.get(k) ?? 0) > 0)
  const thin = judgeKeys.filter((k) => !String(RESERVED_EXPORTS_JUDGE[k] ?? '').trim())
  ok(missing.length === 0, `判据侧台账陈旧（导出已不存在）：${missing.join(',')}`)
  ok(wired.length === 0, `判据侧台账陈旧（这些导出已经有生产调用点了，必须删登记）：${wired.join(',')}`)
  ok(thin.length === 0, `判据侧台账缺理由（登记=承认没人调，必须写清为什么可接受）：${thin.join(',')}`)
  ok(SCRIPTS_SRC.size > 0, 'scripts/** 一个文件都没扫到 —— "生产侧调用点"实际只有 core 内部，口径会悄悄变窄')
})

/* ══════════════════════════ §2.2 数据所有权（越界即 bug） ══════════════════════════ */
section = '§2.2 数据所有权'
console.log('\n── §2.2 数据所有权（每类数据的唯一写入方）')

/** 只去注释、**保留字符串与模板**——SQL 几乎都写在模板/引号里，去字符串就扫不到写语句了 */
function stripCommentsOnly(src) {
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i += 1; continue }
    if (c === '/' && d === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; continue }
    out += c
    i += 1
  }
  return out
}

/** 纯基础设施表：由 `registry.INFRA_TABLES` 独管（单一真源，判据侧只做"不得陈旧"的反向锁） */
const INFRA = new Map(INFRA_TABLES.map((x) => [x.table, x.reason]))
/** 文档要求、本版未建的表：由 `registry.UNBUILT_TABLES` 独管 */
const UNBUILT = new Map(UNBUILT_TABLES.map((x) => [x.table, x.reason]))

t('REGISTRY-NO-OVERLAP：登记表之间不得重叠（同一张表不能既"预留"又"基础设施"又"未建"）', () => {
  const reserved = RESERVED_TABLES.map((x) => x.table)
  const infra = [...INFRA.keys()]
  const unbuilt = [...UNBUILT.keys()]
  const owned = new Set(DATA_OWNERSHIP.flatMap((r) => r.tables))
  const bad = []
  for (const t of reserved) if (infra.includes(t)) bad.push(`${t}: 同时是"预留"与"基础设施"`)
  for (const t of unbuilt) {
    if (infra.includes(t)) bad.push(`${t}: 同时是"未建"与"基础设施"`)
    if (owned.has(t)) bad.push(`${t}: 同时是"未建"与"有 owner"`)
  }
  for (const t of reserved) if (unbuilt.includes(t)) bad.push(`${t}: 同时是"预留"与"未建"`)
  // 预留表必须真实存在（不存在的那是"未建"）
  for (const t of reserved) if (!ddlTables.includes(t)) bad.push(`${t}: 登记为预留但 schema 里没有`)
  ok(bad.length === 0, bad.join('；'))
})
t('REGISTRY-RESERVED-HONEST：登记为"预留"的表必须真的没人写（一旦有写入点就要移出白名单）', () => {
  const bad = []
  for (const x of RESERVED_TABLES) {
    if (!x.reason || !x.docRef) { bad.push(`${x.table}: 预留登记缺 reason 或 docRef`); continue }
    const writers = CORE_FILES.filter((f) => new RegExp(`INSERT\\s+(?:OR\\s+\\w+\\s+)?INTO\\s+${x.table}\\b`, 'i').test(stripJsComments(CORE_SRC.get(f))))
    if (writers.length) bad.push(`${x.table}: 已登记为预留，但 ${writers.join(',')} 在写它（要么撤登记，要么改成真实现）`)
  }
  ok(bad.length === 0, bad.join('；'))
})

/**
 * append-only 账本表：**任何模块可追加**（INSERT），但只有 owner 可读/清理（UPDATE/DELETE）。
 * "谁都能记一笔"与"谁都能改一笔"是两种风险，必须分开判。
 * ⚠️ `registry.js` 目前没有 export 这张清单（注释里提到但未导出）；
 *    一旦导出，这里改成读取即可——这条注释就是提醒。
 */
const APPEND_ONLY_TABLES = ['audit_logs', 'memory_events', 'outbox']
/** 文件 → 模块代号（§2.1 职责表）。api.js 是唯一入口，单独豁免并在断言里注明理由 */
const MODULE_OF = {
  'persona.js': 'PER', 'emotion.js': 'PER', 'locks.js': 'PER', 'relation.js': 'PER',
  'memory.js': 'MEM', 'epistemic.js': 'MEM', 'events.js': 'MEM', 'archive.js': 'MEM', // 归档属"记忆正文/索引/归档"域（§2.2 该行 owner = MEM）
  // embedding.js（V 通道的本地推理供给层）**只写 `memory_embeddings`**（saveEmbeddings 的 upsert）：
  // 该表是 memories 的派生索引（候选向量），registry.DATA_OWNERSHIP 的 MEM 行已把它列在 MEM 名下，
  // 所以按"写入的是记忆域派生索引"归 MEM。归 MEM 不等于免检：一旦它去写别的域的表，
  // §2.2「写语句的模块必须与表 owner 一致」仍会红（分类只解决"谁的地盘"，不豁免越界）。
  'embedding.js': 'MEM',
  'cog.js': 'COG', 'learn.js': 'LEARN', // §8.2 学习模块是独立模块（LEARN），不是 COG 的子模块
  'dlcm.js': 'DLCM', 'assembly.js': 'DLCM',
  'security.js': 'CORE',
}
const CROSS_CUTTING = {
  'api.js': '§9.1 聚合层/唯一对外入口：它代理各模块的写（不是"某个模块越界写别人的表"）',
}

const ownedTables = () => DATA_OWNERSHIP.flatMap((r) => r.tables)

/**
 * 写语句扫描器（可注入文件集合，便于"扫描根为空"自证）。
 * 覆盖维度必须自证：**三类动词**（INSERT / UPDATE / DELETE）都要真的扫到——
 * 否则"只匹配 INSERT"这种假实现会让 UPDATE/DELETE 根本不在遍历集合里（#58）。
 */
const WRITE_RE = /(INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+([A-Za-z_][\w]*)/gi
function scanWrites({ files = CORE_FILES } = {}) {
  const violations = []
  const verbs = new Set()
  let sites = 0
  let filesScanned = 0
  for (const f of files) {
    const raw = CORE_SRC.get(f)
    if (raw === undefined) continue
    filesScanned += 1
    if (CROSS_CUTTING[f]) continue
    const mod = MODULE_OF[f]
    const src = stripCommentsOnly(raw)
    for (const m of src.matchAll(WRITE_RE)) {
      sites += 1
      const verb = m[1].split(/\s/)[0].toUpperCase()
      verbs.add(verb)
      const tbl = m[2]
      if (!mod) continue // 未分类文件由「会写库的文件必须被分类」负责
      const owner = ownerOfTable(tbl)
      if (!owner) continue // 无 owner 的表由「每张业务表都必须有 owner」负责
      if (owner === mod) continue
      if (APPEND_ONLY_TABLES.includes(tbl)) {
        if (verb === 'INSERT') continue // 账本：任何模块可追加
        violations.push(`${f}:${tbl} 对 append-only 表做了 ${verb}（只允许追加）`)
        continue
      }
      violations.push(`${f}:${tbl} 期望 owner=${owner}，实际模块=${mod}`)
    }
  }
  const ok = filesScanned > 0 && violations.length === 0
  return { ok, violations, verbs, sites, files: filesScanned }
}

t('§2.2 所有权：每张表只能有一个 owner（同一表出现在两行 = 所有权冲突）', () => {
  const seen = new Map()
  const bad = []
  for (const row of DATA_OWNERSHIP) {
    if (!row.owner || !row.data || !Array.isArray(row.tables) || row.tables.length === 0) bad.push(`${row.data ?? '?'}: 缺 owner/data/tables`)
    for (const t of row.tables) {
      if (seen.has(t)) bad.push(`${t} 同时属于 ${seen.get(t)} 与 ${row.owner}`)
      else seen.set(t, row.owner)
    }
  }
  ok(bad.length === 0, bad.join('；'))
})
t('§2.2 所有权：登记的表必须真实存在于 schema（或用 UNBUILT_TABLES 显式解释）', () => {
  const bad = []
  for (const t of DATA_OWNERSHIP.flatMap((r) => r.tables)) {
    if (UNBUILT.has(t)) continue
    if (!ddlTables.includes(t)) bad.push(`${t} 在 schema 里不存在，且未登记为未建`)
  }
  ok(bad.length === 0, `这些所有权登记指向不存在的表：${bad.join(', ')}`)
})
t('§2.2 所有权：UNBUILT_TABLES 不得有陈旧条目（登记为"未建"的表一旦建了就要移出）', () => {
  const stale = [...UNBUILT.keys()].filter((t) => ddlTables.includes(t))
  ok(stale.length === 0, `这些表已经建了却还挂在"未建"清单里：${stale.join(',')}`)
})
t('§2.2 所有权：每张业务表都必须有 owner（或登记为 INFRA_TABLES 基础设施表）', () => {
  const owned = new Set(ownedTables())
  const missing = ddlTables.filter((t) => !owned.has(t) && !INFRA.has(t))
  ok(missing.length === 0, `这些表既没有 owner 也没登记为基础设施表：${missing.join(', ')}`)
})
t('§2.2 所有权：INFRA_TABLES 不得有陈旧条目，且每条必须写理由', () => {
  const stale = [...INFRA.keys()].filter((t) => !ddlTables.includes(t))
  ok(stale.length === 0, `白名单里的表在 schema 里不存在：${stale.join(',')}`)
  const noReason = [...INFRA.entries()].filter(([, r]) => !r).map(([t]) => t)
  ok(noReason.length === 0, `这些基础设施表没写理由：${noReason.join(',')}`)
})
t('§2.2 越界：写语句的模块必须与表 owner 一致（api.js 豁免；append-only 表只许 INSERT）', () => {
  const r = scanWrites()
  ok(r.ok, r.violations.join('；'))
})
t('§2.2 越界扫描自证①：扫描根为空必须红（防"扫不到=干净"）', () => {
  ok(scanWrites({ files: [] }).ok === false, '扫描根为空却仍判 ok —— 扫描器可被"扫不到"伪装成通过')
  ok(scanWrites().sites >= 20, `只扫到 ${scanWrites().sites} 处写语句，扫描器可能失效（当前 30+）`)
})
t('§2.2 越界扫描自证②：必须真的扫到 INSERT / UPDATE / DELETE 三类动词（覆盖维度自证，见 #58）', () => {
  const { verbs } = scanWrites()
  const need = ['INSERT', 'UPDATE', 'DELETE']
  const missing = need.filter((v) => !verbs.has(v))
  ok(missing.length === 0, `只匹配到动词 [${[...verbs].join(',')}]，缺 ${missing.join('/')} —— 缺哪类，那类动词的越界就永远扫不到`)
})
t('§2.2 越界：会写库的文件必须被分类（MODULE_OF 或 CROSS_CUTTING），不许"未分类就免检"', () => {
  const WRITE = /(?:INSERT\s+(?:OR\s+\w+\s+INTO|INTO)|UPDATE|DELETE\s+FROM)\s+[a-z_][\w]*/g
  const unclassified = CORE_FILES.filter((f) => {
    if (MODULE_OF[f] || CROSS_CUTTING[f]) return false
    return WRITE.test(stripCommentsOnly(CORE_SRC.get(f)))
  })
  ok(unclassified.length === 0, `这些文件有写语句但没被分类：${unclassified.join(', ')}`)
})

/* ══════════════════════════ TRIGGER_OWN ⇔ DDL（"登记了不校验"等于没登记） ══════════════════════════ */
section = '触发器登记'
console.log('\n── TRIGGER_OWN ⇔ schema.sql 的 CREATE TRIGGER')
const ddlTriggerNames = [...SQL.matchAll(/CREATE\s+TRIGGER\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi)].map((m) => m[1])
const triggerBlockOf = (name) => {
  const i = SQL.search(new RegExp(`CREATE\\s+TRIGGER\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${name}\\b`, 'i'))
  if (i < 0) return null
  const end = SQL.indexOf('END;', i)
  return end < 0 ? SQL.slice(i) : SQL.slice(i, end + 4)
}
const normWs = (s) => String(s).replace(/\s+/g, ' ').trim()

t('TRIGGER-OWN-COVER：登记 ⇔ DDL 的触发器名双向一致（登记错名 / DDL 有未登记 → 红）', () => {
  ok(ddlTriggerNames.length > 0, '一个 CREATE TRIGGER 都没抽到，正则可能失效')
  sameSet(TRIGGER_OWN.map((t) => t.name), ddlTriggerNames, 'TRIGGER_OWN 的 name vs schema.sql 的 CREATE TRIGGER')
})
t('TRIGGER_OWN：每条登记都必须有 name/table/docRef/when/reason', () => {
  const bad = []
  for (const t of TRIGGER_OWN) {
    for (const f of ['name', 'table', 'docRef', 'when', 'reason']) if (!t[f]) bad.push(`${t.name ?? '?'} 缺 ${f}`)
    if (t.docRef && !String(t.docRef).startsWith('§')) bad.push(`${t.name} 的 docRef 不以 § 开头`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('TRIGGER_OWN：登记的 table 与 when 子句必须与 DDL 块一致（名称对不上内容也算错）', () => {
  const onOfBlock = (block) => {
    const m = block.match(/\bON\s+([A-Za-z_]\w*)/i)
    return m ? m[1] : null
  }
  const whenOfBlock = (block) => {
    const m = block.match(/WHEN\s+([\s\S]*?)\s*BEGIN\b/i)
    return m ? normWs(m[1]) : null
  }
  const bad = []
  for (const t of TRIGGER_OWN) {
    const block = triggerBlockOf(t.name)
    if (!block) { bad.push(`${t.name}: DDL 里找不到`); continue }
    const on = onOfBlock(block)
    if (on !== t.table) bad.push(`${t.name}: DDL 的 ON 是 ${on}，登记写 ${t.table}`)
    const when = whenOfBlock(block)
    // 必须**整段相等**（归一空白），不能用子串：少写一段也能当子串通过
    if (when !== normWs(t.when)) bad.push(`${t.name}: WHEN 子句不等（DDL「${when}」vs 登记「${normWs(t.when)}」）`)
  }
  ok(bad.length === 0, bad.join('；'))
})

t('§6.6 五道闸·反向：无审批输入 / 只给 `approved:true` / `approved:false` 一律拒（默认放行已废除）', () => {
  // §6.6（E111 默认开）之后，`self.commit` 默认走外环：证据闸排在四闸**之前**。
  // 本条的题材是**审批闸**（"缺少审批输入 ≠ 审批通过"），所以必须先把证据闸满足掉
  // （≥3 条跨 ≥7 天，数字取自 §6.6 正文）——否则"被拒"会由证据闸给出，
  // 这条断言就退化成空转：绿着，但鉴别力没了。证据闸自己的判据见 batch9-locks 的 S12（EV-1…EV-10）。
  const EVIDENCE_OK = { evidenceCount: 3, spanDays: 8 }
  const api = API.createApi({ db: db2 })
  const cases = [
    ['什么都不给', {}],
    ['只给 approved:true（旧布尔）', { approved: true }],
    ['approved:false', { approved: false }],
    ['只给 approvalOk:true（无真票）', { approvalOk: true }],
    ['调用时自报 approvalPolicy（模型自判"不需要审批"）', { approvalPolicy: 'not_required' }],
  ]
  const bad = []
  for (const [label, meta] of cases) {
    const cand = api['self.propose']({ dim: 'warmth', value: 60 }, { idempotency_key: `gp${(seq += 1)}` }).data.candidateId
    let err = null
    try { api['self.commit'](cand, { idempotency_key: `gc${(seq += 1)}`, ...EVIDENCE_OK, ...meta }) } catch (e) { err = e }
    if (!err) bad.push(`${label}: 竟然通过了`)
    else if (err.code !== 'POLICY_DENIED') bad.push(`${label}: 拒绝码是 ${err.code}`)
    // 归因：证据已给足，所以拒绝**必须**来自审批（含 evidence 说明证据闸抢走了失败）
    else if (/evidence/i.test(String(err.message ?? ''))) bad.push(`${label}: 拒绝来自证据闸而不是审批闸（${err.message}）`)
  }
  ok(bad.length === 0, `${bad.join('；')}（缺少审批输入 ≠ 审批通过）`)
})
t('§6.6 五道闸·正向：**策略层构造期**判定 not_required 时，正常路径必须通过', () => {
  // Q1：审批策略只能由本地策略层决定（构造期配置），调用方/模型自报不算 —— 反向用例在同名"反向"那条里
  const api = API.createApi({ db: db2, approvalPolicy: 'not_required' })
  const cand = api['self.propose']({ dim: 'humor', value: 55 }, { idempotency_key: `hp${(seq += 1)}` }).data.candidateId
  // §6.6 的正向 = **五道闸**都过：证据（≥3 条跨 ≥7 天）+ 策略层 not_required + 其余三闸。
  // 这里给真证据而**不用** `outerLoop:false` 绕过：标题说的就是"五道闸正向"，
  // 用绕过开关就变成了"四道闸正向"，判据会名不副实（要放过它就没必要写这条）。
  const r = api['self.commit'](cand, { idempotency_key: `hc${(seq += 1)}`, evidenceCount: 3, spanDays: 8 })
  ok(r && r.ok === true, '策略层判定"不需要审批"且证据足够后仍被拦 —— 闸误伤正常路径')
  eq(typeof r.data.version, 'number', 'version 类型')
})

t('§9.1 公开边界：四档互不重叠，三档并集 == §9.1 的 13 个方法，四档并集 == API_METHODS', () => {
  const tiers = REG.API_TIERS
  const three = ['stable_public', 'plugin_callable', 'internal']
  const all = three.flatMap((k) => tiers[k] ?? [])
  const dup = all.filter((x, i) => all.indexOf(x) !== i)
  ok(dup.length === 0, `三档之间有重叠：${[...new Set(dup)].join(',')}`)
  // 第四档的**名字不写死**（H-10 期间从 maintenance_host_only 改名为 maintenance_only）：
  // 取"三档之外的那一档"，并要求恰好只有一个——出现第 5 档就会红
  const hostKeys = Object.keys(tiers).filter((k) => !three.includes(k))
  eq(hostKeys.length, 1, `除三档外应恰好有一个维护档，实际有：${hostKeys.join(',')}`)
  const host = tiers[hostKeys[0]] ?? []
  const clash = host.filter((x) => all.includes(x))
  ok(clash.length === 0, `宿主维护档与三档重叠：${clash.join(',')}`)
  ok(host.length > 0, '维护档为空')
  eq(host.length, 1, '维护档应只有 `memory.maintain` 一个（Q4/H-10：它不纳入 13 个稳定公开名单）')
  // §9.1 的"13 个内部方法"= 三档；维护档是独立的一档（不是第 14 个"内部方法"）
  eq(all.length, 13, '三档方法总数（§9.1 的 13 个）')
  const apiMethods = Array.isArray(API.API_METHODS) ? [...API.API_METHODS] : Object.keys(API.API_METHODS)
  sameSet([...all, ...host], apiMethods, '四档并集 vs API_METHODS')
})
t('§9.1/Q4：三档名单「已裁决 ≠ 已实现 ≠ 已验证」（status 三态 + PUBLIC_METHODS_DECIDED 仍为 false）', () => {
  const st = REG.API_TIER_STATUS
  eq(st.decision_status, 'decided', '裁决状态')
  eq(st.implementation_status, 'pending', '实现状态（名单裁决不等于已实现）')
  eq(st.verification_status, 'pending', '验证状态')
  eq(REG.PUBLIC_METHODS_DECIDED, false, 'PUBLIC_METHODS_DECIDED')
})

t('§6.6 五道闸·反向：注入"全放行 gates"仍必须拒（gates 只能加严，不能取消审批）', () => {
  const api = API.createApi({ db: db2 })
  const allPass = ['syntax', 'consistency', 'budget', 'approval'].map((name) => ({ name, run: () => ({ ok: true }) }))
  const cand = api['self.propose']({ dim: 'patience', value: 60 }, { idempotency_key: `ap${(seq += 1)}` }).data.candidateId
  let err = null
  try { api['self.commit'](cand, { idempotency_key: `ac${(seq += 1)}`, gates: allPass }) } catch (e) { err = e }
  ok(err, '注入全放行 gates 后竟然通过了 —— 闸被调用方取消了')
  eq(err.code, 'POLICY_DENIED', '拒绝码')
})

/* ══════════════════════════ 待批台账 + 小节归属（pending.js v3） ══════════════════════════ */
section = '待批台账'
console.log('\n── 待批台账（动态） + SECTION_OWNERSHIP（稳定）')

/**
 * 待批表是**动态**的：实现了就必须删（否则"没做"看着像"做完"）。
 * 所以不能把它的行钉成静态契约（批 2 落地时就红过 4 条）。
 * 稳定契约改为 SECTION_OWNERSHIP（小节归属哪一批，不随实现完成而消失）。
 */
const CURRENT_BATCH = 9 // 已落地的批次数；批 ≤ 此值的小节必须"有实现"或"仍在待批表"
/** 项目批次总数（文档 §13 只给四个阶段，批次是项目内部约定：见 next/test/batch9-*）。新增批次时改这一个常量 */
const MAX_BATCH = 9

/** 归属批 ≤ 2 的小节 → 行为探针（探针失败 = 该节其实没实现） */
const SECTION_PROBE = {
  '§4.1': () => ddlTables.length >= 45 && TABLE_LEDGER.length >= 45,
  '§4.2': () => memCols.includes('gist') && memCols.includes('memory_strength') && memCols.length >= 46,
  '§4.3': () => D.docTables.length === 43 && D.docTables.every((x) => ddlTables.includes(x)),
  '§4.4': () => C.updatesUserAccess('user', 'explicit_query') === true && C.updatesUserAccess('admin', 'admin_view') === false,
  '§4.5': () => C.STATUS_VALUES.length === 6 && C.EPISTEMIC_VALUES.includes('retracted') && !C.STATUS_VALUES.includes('retracted'),
  '§5.2': () => M.similarity2Gram('abc', 'abc') === 1 && String(M.contentHashOf('g')).length === 64,
  '§5.3': () => Math.abs(C.decayFactor({ type: 'semantic', r0: 1, sStrength: 0, days: 277 }) - 0.5) < 1e-9,
  '§5.3.1': () => T.clamp01(2) === 1 && T.clamp01(-1) === 0 && T.retentionFactor(0.5, 1) === 0.5,
  '§5.4': () => E.canConsolidateEpistemic('observed') === true && E.canConsolidateEpistemic('confirmed') === false,
  // §5.5 巩固作业：三个作业上限 / 再巩固六条限制 / 语义化双痕迹 / 摘要八检查 + **真打 API 作业路径**
  '§5.5': () => {
    if (!(CS.withinJobLimit('micro', 30) === true && CS.withinJobLimit('micro', 31) === false)) return false
    if (!(CS.canReconsolidate({ withinWindowCount: 3, evidenceConfidence: 0.9 }).allowed === false)) return false
    if (!(CS.semanticize({ detail: 'D1' }).detail === 'D1')) return false
    if (!(CS.checkSummary([]).published === true && CS.checkSummary([CS.SUMMARY_CHECKS[0]]).published === false)) return false
    if (CS.SUMMARY_CHECKS.length !== 8) return false
    // 作业层：走 createApi 的 memory.consolidate（纯函数过不代表作业路径通）
    const api = API.createApi({ db: db2 })
    const r = api['memory.consolidate']('micro', { idempotency_key: `k${(seq += 1)}` })
    return Boolean(r && r.ok === true && r.data && typeof r.data.processed === 'number' && 'skipped' in r.data && 'published' in r.data)
  },
  '§5.6.1': () => Math.abs(R.wMax(['L']) - 1 / 61) < 1e-12,
  '§5.6.2': () => typeof R.fuse === 'function' && typeof R.admit === 'function' && Math.abs(R.wMax(['L']) - 1 / 61) < 1e-12,
  '§5.6.3': () => R.PRECISION_TIERS.join() === 'quote,detail,gist' && R.nextTier('quote') === 'detail' && R.nextTier('gist') === null,
  '§5.7': () => C.lifecycleState({ status: 'active', createdAt: iso(NOW - D.dormantDays * DAY) }, NOW) === 'dormant',
  '§5.8': () => EV.visibleAt({ createdAt: iso(NOW + DAY) }, NOW) === false && EV.visibleAt({ createdAt: iso(NOW - DAY) }, NOW) === true,
  // §9.2 outbox：写库与事件同一事务（recordEvent 真写 memory_events）
  '§9.2': () => {
    const id = `probe-ev-${(seq += 1)}`
    EV.recordEvent(db2, { memoryId: id, kind: 'created', at: iso(NOW), seq: 1 })
    return db2.prepare('SELECT count(*) AS n FROM memory_events WHERE memory_id = ?').get(id).n === 1
  },
  '§11': () => getParam('memory.retrieval').topK === 5 && Object.keys(getAllParams()).length >= 16,
  // ── 批 3–9：随 CURRENT_BATCH 抬到 9 补齐（此前这段保护是空的）──
  '§5.6': () => Object.keys(CHN.INTENT_CHANNELS).length === 7 && typeof CHN.runChannels === 'function',
  '§6.2': () => LK.LOCK_KINDS.length === 5 && LK.DEFAULT_GATES.length === 4 && typeof LK.changeConstitution === 'function',
  '§6.4': () => Object.keys(EMO.EMOTION_DIRECTIONS).length === 12 && typeof EMO.derivePAD === 'function' && typeof EMO.appraise === 'function',
  '§6.5': () => typeof REL.relationStage === 'function' && typeof REL.relationFallback === 'function' && typeof REL.applyRelationEvent === 'function',
  // §6.6 漂移预算与成长弧线（**只打漂移/弧线本身**，不得拿 §8.1/§8.2 的符号充数）
  '§6.6': () => JSON.stringify(PRS.driftBudgetFor('warmth')) === '[3,10]'
    && PRS.growthArcFor('warmth').band === 5
    && PRS.withinArc('warmth', 80, 82) === true
    && PRS.withinArc('warmth', 80, 90) === false,
  '§7.3': () => {
    const a = DLM.allocateBudget(1000)
    return a && a.total === 1000 && Object.keys(a.perSegment).length === 7
  },
  '§7.4': () => ASM.ASSEMBLY_STEP_COUNT === 11 && ASM.ASSEMBLY_STEPS.length === 11 && typeof DLM.assembleContext === 'function',
  '§7.5': () => ASM.SELF_CHECKS.length === 10 && typeof ASM.runSelfCheck === 'function',
  '§8.1': () => typeof COG.classifyHorizon === 'function' && typeof COG.beliefInjection === 'function' && Object.keys(COG.HORIZONS).length === 4,
  '§8.2': () => typeof LRN.runLearn === 'function' && typeof LRN.decideDegradation === 'function' && typeof LRN.autoUpdatePermission === 'function',
  '§10.1': () => SEC.CLOUD_POLICIES.length === 4 && SEC.deriveCloudPolicy('restricted') === 'deny',
  '§10.5': () => Object.keys(SEC.AUTH_PROFILES).length === 3 && typeof SEC.authorize === 'function',
}

t(`SECTION_OWNERSHIP 卫生：section 形如 §x.y、batch ∈ 1..${MAX_BATCH} 整数、topic 非空、section 不重复`, () => {
  const bad = []
  for (const s of SECTION_OWNERSHIP) {
    if (!/^§\d+(\.\d+)*$/.test(String(s.section))) bad.push(`${s.section}: section 形状不对`)
    if (!Number.isInteger(s.batch) || s.batch < 1 || s.batch > MAX_BATCH) bad.push(`${s.section}: batch=${s.batch} 不是 1..${MAX_BATCH} 的整数`)
    if (!s.topic) bad.push(`${s.section}: topic 为空`)
  }
  const names = SECTION_OWNERSHIP.map((s) => s.section)
  const dup = names.filter((n, i) => names.indexOf(n) !== i)
  if (dup.length) bad.push(`重复登记：${[...new Set(dup)].join(',')}`)
  ok(bad.length === 0, bad.join('；'))
})
t('SECTION_OWNERSHIP：每个 section 都能在文档里找到同名小节标题（防写 §9.9）', () => {
  const bad = SECTION_OWNERSHIP.filter((s) => !sectionTextByRef(s.section)).map((s) => s.section)
  ok(bad.length === 0, `文档里找不到这些小节：${bad.join(',')}`)
})
t('ownerBatchOf() 与 SECTION_OWNERSHIP 一致（未知 section → null）', () => {
  for (const s of SECTION_OWNERSHIP) eq(ownerBatchOf(s.section), s.batch, `${s.section} 的归属批`)
  eq(ownerBatchOf('§99.9'), null, '未知小节的归属')
})
t('待批表：每条 docRef 都是文档里真实存在的小节，且必须有 SECTION_OWNERSHIP 归属', () => {
  const bad = []
  for (const p of PENDING_IMPLEMENTATIONS) {
    if (!sectionTextByRef(p.docRef)) bad.push(`${p.id}:${p.docRef} 文档里不存在这一节`)
    else if (ownerBatchOf(p.docRef) === null) bad.push(`${p.id}:${p.docRef} 在 SECTION_OWNERSHIP 里没有归属`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('待批表：若有归属，pending.batch 不得早于归属批（防把后批的事写成前批）', () => {
  const bad = []
  for (const p of PENDING_IMPLEMENTATIONS) {
    const own = ownerBatchOf(p.docRef)
    if (own === null) continue
    if (p.batch < own) bad.push(`${p.id}: docRef=${p.docRef} 归属批 ${own}，待批却写成批 ${p.batch}`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('已实现小节的行为探针全部通过（探针失败 = 这一节其实没实现）', () => {
  const bad = []
  for (const [sec, probe] of Object.entries(SECTION_PROBE)) {
    try { if (!probe()) bad.push(`${sec}: 探针返回 false`) } catch (e) { bad.push(`${sec}: ${e.message}`) }
  }
  ok(bad.length === 0, bad.join('；'))
})
t('探针表只覆盖"归属批 ≤ 当前批"的小节（不许替还没到的批背书）', () => {
  const bad = Object.keys(SECTION_PROBE).filter((sec) => {
    const own = ownerBatchOf(sec)
    return own === null || own > CURRENT_BATCH
  })
  ok(bad.length === 0, `以下小节要么没归属、要么归属批 > ${CURRENT_BATCH} 却已有"已实现"探针：${bad.join(',')}`)
})
t('探针不得张冠李戴：每节探针体必须互不相同（防"复制粘贴的探针"过防漏批闸）', () => {
  const seen = new Map()
  const dup = []
  for (const [sec, fn] of Object.entries(SECTION_PROBE)) {
    const body = String(fn).replace(/\s+/g, ' ').trim()
    if (seen.has(body)) dup.push(`${sec} 与 ${seen.get(body)} 的探针体逐字相同`)
    else seen.set(body, sec)
  }
  ok(dup.length === 0, dup.join('；'))
})
t('保护必须跟上事实：CURRENT_BATCH 不得低于 SECTION_OWNERSHIP 的最大归属批', () => {
  const maxOwned = Math.max(...SECTION_OWNERSHIP.map((s) => s.batch))
  ok(CURRENT_BATCH >= maxOwned, `CURRENT_BATCH=${CURRENT_BATCH} 但已有小节归属批 ${maxOwned}：批 ${CURRENT_BATCH + 1}–${maxOwned} 的"防漏批"保护当前是空的`)
  ok(MAX_BATCH >= maxOwned, `MAX_BATCH=${MAX_BATCH} < 实际最大归属批 ${maxOwned}`)
})
t('防漏批：归属批 ≤ 当前批的小节，必须"有实现探针"或"仍在待批表"', () => {
  const pendingSections = new Set(PENDING_IMPLEMENTATIONS.map((p) => p.docRef))
  const bad = SECTION_OWNERSHIP.filter((s) => s.batch <= CURRENT_BATCH)
    .filter((s) => !pendingSections.has(s.section) && !SECTION_PROBE[s.section])
    .map((s) => `${s.section}（批 ${s.batch}）`)
  ok(bad.length === 0, `既无实现探针、也不在待批表：${bad.join(',')}`)
})

t('待批台账卫生：ledgerProblems() 为空（缺字段 / 重复 id / batch 非整数 / docRef 不以 § 开头）', () => {
  eq(ledgerProblems(), [], 'ledgerProblems()')
})
t('待批台账：id 的 P<n>- 前缀必须与 batch 一致', () => {
  const bad = PENDING_IMPLEMENTATIONS.filter((p) => {
    const m = /^P(\d)-/.exec(String(p.id || ''))
    return !m || Number(m[1]) !== p.batch
  }).map((p) => `${p.id}: 前缀与 batch=${p.batch} 不符`)
  ok(bad.length === 0, bad.join('；'))
})
t('批 1 必须没有待办（overdue(1) 为空）', () => {
  eq(overdue(1).map((p) => p.id), [], 'overdue(1)')
})
t('已实现的能力不得留在待批台账里（按 docRef 命中已落地能力）', () => {
  const probes = [
    { cap: 'H→τ 换算 halfLifeToTau', pattern: /§5\.3\.2/, has: () => typeof C.halfLifeToTau === 'function' && Math.abs(C.halfLifeToTau('episodic') - D.docH.episodic / Math.LN2) < 1e-9 },
    { cap: '显著性门 passesGate', pattern: /§5\.1(?![.\d])/, has: () => typeof C.passesGate === 'function' },
    { cap: '衰减/强化 decayFactor·reinforceMemory', pattern: /§5\.3(?![.\d])/, has: () => typeof C.decayFactor === 'function' && typeof C.reinforceMemory === 'function' },
    { cap: '准入与融合 recall.admit/fuse', pattern: /§5\.6\.2/, has: () => typeof R.admit === 'function' && typeof R.fuse === 'function' },
    { cap: 'retention_factor', pattern: /§5\.3\.1/, has: () => typeof T.retentionFactor === 'function' },
  ]
  const bad = []
  for (const pr of probes) {
    if (!pr.has()) continue
    for (const p of PENDING_IMPLEMENTATIONS) {
      if (pr.pattern.test(p.docRef)) bad.push(`${p.id} 声称待办「${pr.cap}」，但该能力已实现`)
    }
  }
  ok(bad.length === 0, bad.join('；'))
})
t('尚未实现的必须项仍按 id 存在（集合断言，删一条不会被同节其它条目蒙混）', () => {
  // 只列"到当前批次确实未实现、且文档未裁决"的条目；实现完成的一律进 RETIRED_IDS
  //   P4-RULE-BODIES  —— §6.3 的 18 条规则正文，文档 §15-5 自标 [未决]，不可"实现"
  //   P6-APPROVAL-BIND —— 审批票绑定：security.js 里 authorizeRequest === authorize（只是别名），无票绑定逻辑
  const required = ['P4-RULE-BODIES', 'P6-APPROVAL-BIND', 'P7-EVAL-AB']
  const ids = new Set(pendingIds())
  const missing = required.filter((id) => !ids.has(id))
  ok(missing.length === 0, `台账缺条目：${missing.join(',')}`)
})
t('台账每条：docAnchor 必须落在它声明的 anchorRef 章节里', () => {
  const bad = []
  for (const p of PENDING_IMPLEMENTATIONS) {
    const secText = sectionTextByRef(p.anchorRef)
    if (!secText) { bad.push(`${p.id}: 文档里找不到章节 ${p.anchorRef}`); continue }
    if (!secText.includes(p.docAnchor)) bad.push(`${p.id}: docAnchor 不在 ${p.anchorRef} 内`)
  }
  ok(bad.length === 0, bad.join('；'))
})
/**
 * 锚指纹（防"同节顶替"）：待批表是**动态**的（实现完就删），不能像以前那样把 id 钉死；
 * 但锚的**内容**必须钉死，否则"同节换一句"永远抓不到。
 * 契约：id → sha1(docAnchor) 前 16 位十六进制。
 * 退役必须**显式**：某 id 因实现完成从待批表消失时，必须同时出现在 RETIRED_IDS。
 */
const ANCHOR_FP = {
  'P2-OUTBOX-TX': '40451b9819d73a8e',
  'P3-CHANNELS': '8da0bdfc83e7d87e',
  'P4-EMOTION-DIRECTIONS': '7c00e0487effd30a',
  'P4-INTENSITY': '09fe5a56f6b61a0c',
  'P4-PAD-DERIVE': '58df079c15f93820',
  'P4-RULE-BODIES': '6de095834dd03e5a',
  'P4-STAGE-TRANSITION': '1e479f46f2d1f8e9',
  'P4-HABIT-DECAY': 'ee418c3e46c97630',
  'P4-DRIFT-APPLY': '35c0c096ae06f459',
  'P5-ASSEMBLE-11': '76ecf2ece468214d',
  'P5-STABLE-PREFIX': '668cf70fe67b8a2f',
  'P5-SELFCHECK': '3a8d98dc8512366f',
  'P5-PARAM-IO': '21c03320b087fb5b',
  'P6-PRIVACY-GATE': '4fa4f515e4de4815',
  'P6-AUTH': 'fe7de38980b2a083',
  'P6-DELETION-STEPS': '925c37b2b1ce9028',
  'P6-APPROVAL-BIND': 'd6e1853cacb9a81b',
  'P6-ERROR-THROWS': 'dacb7e0f41fd0ba2',
  'P7-EVAL-AB': 'd4b81c1b214b1385',
  // ── 正文 [未决] 主题登记（12 条）：**不是"实现待批"**，而是"文档里有未决、代码里必须显式登记"。
  //    probeExport 一律是 `__pending_*` 占位符（对应符号不存在），docStatus='undecided'。
  //    它们存在的意义：让"文档里有未决、代码里没登记"这件事可被判据发现。
  'P2-ENTITY-MAP': 'd4a30b6378fb0067',
  'P2-AUTORECALL-IS-USE': 'caa34fca298a504f',
  'P7-TWO-THRESHOLDS': 'b08f2e649931b4de',
  'P2-MEMORY-EVENTS': '8e4ee448c342020e',
  'P5-ANCHOR-120': '188bc64a048c8732',
  'P7-HOST-COMPACTION': 'cb0d4dbca95a570c',
  'P6-PUBLIC-METHODS': '54c2c20598556909',
  'P6-TOOL-METHOD-MAP': '641f9c541be40a7b',
  'P6-CODE-MIGRATION': 'c028cb7df6b2a449',
  'P6-BACKUP-RETENTION': 'a2d958ba6dd08caf',
  'P7-PRODUCTION-RECALL': '6f5533d45ae9ddb5',
  'P7-ENDTOEND-P95': '4fad23ec18c52062',
  // 正文 [未决] 主题登记（续）：§5.6.3 三档精度投影 applyPrecision 的生产调用点
  'P5-PRECISION-PROD': 'c67cd311edbc0b54',
  // §7.5 注入唯一：文档要求"无重复注册"，但实现里没有独立注册表（段清单是编译期常量），
  // 唯一可观测载体是 state_kv 的 dlcm.segments → 显式登记为未决，不假装实现。
  'P7-INJECT-UNIQUE': '9b2940b60bf56870',
  // §6.3 等权评分权重是**实现自设**（文档未给具体权重值）→ 登记为未决，不假装文档给了
  'P6-SCORE-WEIGHTS': '649a6412af4014ae',
}
/** next/core/*.js 的**全部导出名**（静态汇总）：用来判定"声称待办的实现点是不是已经存在" */
const CORE_EXPORTS = (() => {
  const set = new Set()
  for (const f of fs.readdirSync(CORE)) {
    if (!f.endsWith('.js') || f === 'pending.js') continue
    const src = fs.readFileSync(path.join(CORE, f), 'utf8')
    for (const m of src.matchAll(/export\s+(?:async\s+)?(?:const|function|class)\s+([A-Za-z_$][\w$]*)/g)) set.add(m[1])
    for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
      for (const part of m[1].split(',')) {
        const nm = part.trim().split(/\s+as\s+/).pop()
        if (nm) set.add(nm)
      }
    }
  }
  return set
})()

/** 因实现完成而退役的待办 id（显式声明 + 退役原因，不是静默删除） */
const RETIRED_IDS = [
  { id: 'P2-RECALL-ADMIT', reason: '批 2 实现完成（召回准入）' },
  { id: 'P2-RETENTION', reason: '批 2 实现完成（retention_factor）' },
  { id: 'P2-FUZZY', reason: '批 2 实现完成（模糊通道）' },
  { id: 'P2-ACCESSLOG', reason: '批 2 实现完成（访问记录）' },
  { id: 'P2-EVENTS', reason: '批 2 实现完成（事件与回放）' },
  { id: 'P2-LIFECYCLE-JOB', reason: '批 2 实现完成（生命周期作业）' },
  { id: 'P5-STABLE-PREFIX', reason: '批 5 实现完成（§7.2 稳定前缀 → core/dlcm.js 的 buildPrefix / PREFIX_SEGMENTS）' },
  { id: 'P5-ASSEMBLE-11', reason: '批 5 实现完成（§7.4 组装 11 步 → core/dlcm.js 的 assembleContext）' },
  { id: 'P2-OUTBOX-TX', reason: '批 2 实现完成（§9.2 outbox 同事务 → core/events.js#recordEvent）' },
  { id: 'P3-CHANNELS', reason: '批 3 实现完成（§5.6 六路通道 → core/channels.js#runChannels）' },
  { id: 'P4-EMOTION-DIRECTIONS', reason: '批 4 实现完成（§6.4 情绪方向表 → core/emotion.js#EMOTION_DIRECTIONS）' },
  { id: 'P4-INTENSITY', reason: '批 4 实现完成（§6.4 intensity → core/emotion.js#intensity）' },
  { id: 'P4-PAD-DERIVE', reason: '批 4 实现完成（§6.4 PAD 派生 → core/emotion.js#derivePAD）' },
  { id: 'P4-STAGE-TRANSITION', reason: '批 4 实现完成（§6.5 阶段跃迁 → core/relation.js#relationStage）' },
  { id: 'P4-HABIT-DECAY', reason: '批 4 实现完成（§6.5 习惯周期消退 → core/persona.js#decayHabits）' },
  { id: 'P4-DRIFT-APPLY', reason: '批 4 实现完成（§6.6 漂移预算与成长弧线 → core/persona.js#applyDrift）' },
  { id: 'P5-SELFCHECK', reason: '批 5 实现完成（§7.5 自检 10 项 → core/assembly.js#runSelfCheck）' },
  { id: 'P5-PARAM-IO', reason: '批 5 实现完成（§11 参数读写 → core/params.js#getParam）' },
  { id: 'P6-PRIVACY-GATE', reason: '批 6 实现完成（§10.1 外发闸 → core/security.js#egressDecision / deriveCloudPolicy）' },
  { id: 'P6-AUTH', reason: '批 6 实现完成（§10.5 鉴权三档 + 浏览器防护 → core/security.js#authorize）' },
  { id: 'P6-DELETION-STEPS', reason: '批 6 实现完成（§10.4 删除七步 → core/security.js#runDeletion + DELETION_STEPS）' },
  { id: 'P6-ERROR-THROWS', reason: '批 6 实现完成（§9.3 13 公共码抛出点：ERROR_TRIGGERS 8 条 + api.js 内联 5 条）' },
  { id: 'P8-HOST-COMPACTION', reason: '改名为 P7-HOST-COMPACTION（批次由 8 改回 7，显式记录，非静默删除）' },
]
const RETIRED_SET = new Set(RETIRED_IDS.map((r) => r.id))
const fpOf = (s) => crypto.createHash('sha1').update(String(s), 'utf8').digest('hex').slice(0, 16)

t('锚指纹：每条待批条目都必须在 ANCHOR_FP 里（新增条目不同步契约 → 红）', () => {
  const missing = pendingIds().filter((id) => !Object.hasOwn(ANCHOR_FP, id))
  ok(missing.length === 0, `未登记锚指纹：${missing.join(',')}`)
})
t('锚指纹：指纹必须与 sha1(docAnchor) 相等（同节顶替 / 改一个符号 → 红）', () => {
  const bad = []
  for (const p of PENDING_IMPLEMENTATIONS) {
    const want = ANCHOR_FP[p.id]
    if (!want) continue // 由上一条负责报
    const got = fpOf(p.docAnchor)
    if (got !== want) bad.push(`${p.id}: 锚指纹不符（当前锚 ${JSON.stringify(p.docAnchor)}）`)
  }
  ok(bad.length === 0, bad.join('；'))
})
t('锚指纹：契约表里已不在待批表的 id 必须显式退役（见 RETIRED_IDS），不能静默删除', () => {
  const live = new Set(pendingIds())
  const gone = Object.keys(ANCHOR_FP).filter((id) => !live.has(id))
  const undeclared = gone.filter((id) => !RETIRED_SET.has(id))
  ok(undeclared.length === 0, `这些 id 已从待批表消失但没在 RETIRED_IDS 里声明：${undeclared.join(',')}`)
})
t('锚指纹：RETIRED_IDS 每条都必须写明退役原因（半年后仍能看懂为什么退）', () => {
  const bad = []
  for (const r of RETIRED_IDS) {
    if (!r.id) bad.push('有条目缺 id')
    if (!r.reason) bad.push(`${r.id}: 缺退役原因`)
  }
  const ids = RETIRED_IDS.map((r) => r.id)
  const dup = ids.filter((n, i) => ids.indexOf(n) !== i)
  if (dup.length) bad.push(`重复退役：${[...new Set(dup)].join(',')}`)
  ok(bad.length === 0, bad.join('；'))
})
t('锚指纹：RETIRED_IDS 不得与当前待批表重叠（退役 id 不得"复活"而不清账）', () => {
  const live = new Set(pendingIds())
  const both = [...RETIRED_SET].filter((id) => live.has(id))
  ok(both.length === 0, `这些 id 既在 RETIRED_IDS 又在待批表：${both.join(',')}`)
})
t('待批台账：probeExport 声明的符号若已导出，说明该条应退役（未决登记不得已有实现点）', () => {
  const bad = []
  for (const p of PENDING_IMPLEMENTATIONS) {
    for (const sym of p.probeExport ?? []) {
      if (String(sym).startsWith('__pending_')) continue // 显式占位符＝尚未实现
      if (CORE_EXPORTS.has(sym)) bad.push(`${p.id}: probeExport「${sym}」已在 next/core 某模块导出，应移入 RETIRED_IDS`)
    }
  }
  ok(bad.length === 0, bad.join('；'))
})
t('台账卫生检查抓重复：重复 id / 重复 anchor 都必须报出', () => {
  const base = PENDING_IMPLEMENTATIONS.find((p) => p.docAnchor && p.anchorRef)
  ok(base, '台账里没有可复制的条目')
  const n0 = PENDING_IMPLEMENTATIONS.length
  PENDING_IMPLEMENTATIONS.push({ ...base }) // 重复 id + 重复 anchor
  PENDING_IMPLEMENTATIONS.push({ ...base, id: 'PX-DUP-ANCHOR' }) // 仅重复 anchor
  let probs
  try {
    probs = ledgerProblems()
  } finally {
    PENDING_IMPLEMENTATIONS.length = n0
  }
  ok(probs.some((x) => String(x).includes('duplicate id')), `没报出重复 id：${JSON.stringify(probs)}`)
  ok(probs.some((x) => String(x).includes('duplicate anchor')), `没报出重复 anchor：${JSON.stringify(probs)}`)
  eq(ledgerProblems(), [], '清理后台账应恢复干净')
})
/**
 * 文档自身的不一致（§12.6 #24「未决清单覆盖」）——三条**可复核的推导规则**，全部在下方代码里：
 *   规则 A：`### 15.x` 标题里的「N 条」必须等于该节表格的数据行数 → 不等记 `<节>:<声明>≠<实际>`
 *   规则 B：§15.A 与 §15.B 的表格行号不得重号（§15.B 从 12 起 → 与 §15.A 的 12 撞号）→ `§15.A/§15.B:重号12`
 *   规则 C：§12.6「第 A–B 项各自的变异测试」声明的项数（B−A+1）必须等于其下表的数据行数 → `§12.6:<声明>≠<实际>`
 *   规则 D：§16.4 的补丁号**必须带版本前缀**（文档 doc:1810-1812 的 `[规范]`：「禁止裸写 `P0-1`」）。
 *           切片 `### 16.4` → `### 16.5`；取表格数据行第一格；匹配 `^[A-Z]\d+-\d+$` 即"该带前缀却没带" →
 *           `§16.4:裸编号(<逗号分隔>)`。今日实测命中 doc:1895 / 1896 / 1897（P1-10 / P1-11 / P1-12）。
 * 三者都由本脚本从文档**实测**，再与 pending.js 的 DOC_SELF_INCONSISTENCIES 做集合相等：
 * "改了文档不改登记" 与 "登记了不存在的偏差" 两个方向都会红。
 */
/** 规则 D：反向扫「该带版本前缀却没带」的补丁号（正向扫 `V\d{3}-…` 会漏掉它们） */
const ruleD = () => {
  const s = docSection(/^### 16\.4 /, /^### 16\.5 /)
  const bare = cellRows(s).map((c) => String(c[0]).trim()).filter((x) => /^[A-Z]\d+-\d+$/.test(x))
  return bare.length ? `§16.4:裸编号(${bare.join(',')})` : null
}
const docInconsistencies = (() => {
  const out = []
  const s15a = docSection(/^### 15\.A /, /^### 15\.B /)
  const s15b = docSection(/^### 15\.B /, /^## 16\./)
  const numsOf = (s) => cellRows(s).filter((c) => /^\d+$/.test(c[0])).map((c) => Number(c[0]))
  const declaredOf = (s) => {
    const m = s.match(/（(\d+)\s*条）/)
    return m ? Number(m[1]) : null
  }
  // 规则 A
  for (const [label, s] of [['§15.A', s15a], ['§15.B', s15b]]) {
    const declared = declaredOf(s)
    const actual = numsOf(s).length
    if (declared !== null && declared !== actual) out.push(`${label}:${declared}≠${actual}`)
  }
  // 规则 B
  const aNums = numsOf(s15a)
  const bNums = numsOf(s15b)
  const dupNums = aNums.filter((x) => bNums.includes(x))
  if (dupNums.length) out.push(`§15.A/§15.B:重号${dupNums.join(',')}`)
  // 规则 C
  const s126 = docSection(/^### 12\.6 /, /^### 12\.7 /)
  const head = s126.match(/第\s*(\d+)[–-](\d+)\s*项/)
  if (head) {
    const tail = s126.slice(s126.indexOf(head[0])).split(/\r?\n/)
    const tbl = []
    let started = false
    for (const l of tail) {
      if (l.startsWith('|')) { started = true; tbl.push(l) } else if (started) break
    }
    const rows = Math.max(0, tbl.length - 2) // 去掉表头与分隔行
    const declared = Number(head[2]) - Number(head[1]) + 1
    if (rows !== declared) out.push(`§12.6:${declared}≠${rows}`)
  }
  // 规则 D
  const d = ruleD()
  if (d) out.push(d)
  return out
})()
t('DOC_SELF_INCONSISTENCIES：必须是字符串数组、无重复、非空项', () => {
  ok(Array.isArray(DOC_SELF_INCONSISTENCIES), 'DOC_SELF_INCONSISTENCIES 不是数组')
  const bad = DOC_SELF_INCONSISTENCIES.filter((x) => typeof x !== 'string' || !x.trim())
  ok(bad.length === 0, `含非字符串或空项：${JSON.stringify(bad).slice(0, 200)}`)
  eq(new Set(DOC_SELF_INCONSISTENCIES).size, DOC_SELF_INCONSISTENCIES.length, '有重复项')
})
t('DOC_SELF_INCONSISTENCIES：与文档实际不符项集合相等（文档修好一条，登记必须删一条）', () => {
  sameSet(DOC_SELF_INCONSISTENCIES, docInconsistencies, '登记 vs 文档实测不符项')
})
t('DOC_DIRECTIONAL_CONFLICTS：必须是数组，每项 section/topic/resolution 三个非空字符串', () => {
  ok(Array.isArray(DOC_DIRECTIONAL_CONFLICTS), '不是数组')
  ok(DOC_DIRECTIONAL_CONFLICTS.length > 0, '"方向冲突"登记是空数组（A-4 裁决要求至少登记 §5.8.5）')
  const bad = []
  DOC_DIRECTIONAL_CONFLICTS.forEach((x, i) => {
    for (const f of ['section', 'topic', 'resolution']) {
      if (typeof x?.[f] !== 'string' || !x[f].trim()) bad.push(`第 ${i + 1} 项缺 ${f}`)
    }
    if (x?.section && !String(x.section).startsWith('§')) bad.push(`第 ${i + 1} 项的 section 不以 § 开头（${x.section}）`)
  })
  ok(bad.length === 0, bad.join('；'))
})
t('DOC_DIRECTIONAL_CONFLICTS：必须包含 §5.8.5（A-4 裁决的登记不能丢）', () => {
  ok(DOC_DIRECTIONAL_CONFLICTS.some((x) => String(x.section) === '§5.8.5'),
    `登记里没有 §5.8.5：${DOC_DIRECTIONAL_CONFLICTS.map((x) => x.section).join(',')}`)
})
t('DOC_DIRECTIONAL_CONFLICTS 与 DOC_SELF_INCONSISTENCIES 不相交（方向冲突不得混进"文档实测"集合）', () => {
  const bad = []
  for (const x of DOC_DIRECTIONAL_CONFLICTS) {
    const hit = DOC_SELF_INCONSISTENCIES.filter((s) => String(s).startsWith(String(x.section)))
    if (hit.length) bad.push(`${x.section} 同时出现在 DOC_SELF_INCONSISTENCIES：${hit.join(',')}`)
  }
  ok(bad.length === 0, bad.join('；'))
})

t('规则 D 单条可见：§16.4 的裸补丁号必须逐字在册（集合相等之外的另一粒度）', () => {
  const d = ruleD()
  if (!d) return // 文档已修好 → 上面的集合相等会要求登记同步删掉
  ok(DOC_SELF_INCONSISTENCIES.includes(d), `文档 §16.4 存在裸补丁号，但登记里没有这一条：${d}`)
})
t('台账卫生检查不是空实现：塞一条脏记录必须被完整报出', () => {
  const dirty = { id: 'PX-DIRTY', item: 'x', docRef: '5.3', batch: 2.5 } // 缺 docAnchor + batch 非整数 + docRef 不以 § 开头
  PENDING_IMPLEMENTATIONS.push(dirty)
  let probs
  try {
    probs = ledgerProblems()
  } finally {
    PENDING_IMPLEMENTATIONS.pop()
  }
  ok(Array.isArray(probs), 'ledgerProblems() 没返回数组')
  ok(probs.some((x) => String(x).includes('PX-DIRTY')), `脏记录没被报出（可能只查了空表）：${JSON.stringify(probs)}`)
  ok(probs.length >= 3, `脏记录的问题没报全：${JSON.stringify(probs)}`)
  eq(ledgerProblems(), [], '清理后台账应恢复干净')
})
t('文档锚全部命中：anchorMissingIds(设计文档) 为空', () => {
  eq(anchorMissingIds(DOC), [], 'anchorMissingIds(DOC)')
})
t('文档锚机制不是空实现：改一个符号即应报出对应 id', () => {
  const target = pendingById('P4-RULE-BODIES')
  ok(target, '台账里没有 P4-RULE-BODIES')
  const anchor = target.docAnchor
  ok(DOC.includes(anchor), `文档里找不到该条的 docAnchor：${anchor}`)
  // 在锚中间插一个文档里没有的符号：保证 (a) 一定与原文不同 (b) 原锚不再作为子串命中
  const mid = Math.floor(anchor.length / 2)
  const mutated = `${anchor.slice(0, mid)}◇${anchor.slice(mid)}`
  ok(!mutated.includes(anchor), '构造的"改动后锚"仍包含原锚，测不出东西')
  const hit = anchorMissingIds(DOC.replace(anchor, mutated))
  ok(hit.includes(target.id), `改了文档锚却没报出 ${target.id}（锚机制可能是空实现）`)
})
section = '交叉锚（续）'
console.log('\n── 交叉锚（续）：§5.6.1 / §5.3 / §5.1 / §5.7 / §11')
t('交叉锚 通道权重：§5.6.1 表 = §11 = 实现（六路逐项）', () => {
  const w561 = {}
  for (const c of cellRows(docSection(/^#### 5\.6\.1 /, /^#### /))) {
    const m = unq(c[0]).match(/^([LVGTAP])\s/)
    if (!m || c.length < 3) continue
    const n = c[2].match(/[\d.]+/)
    if (n) w561[m[1]] = Number(n[0])
  }
  const w11 = {}
  for (const m of (p11['memory.scoring.channelWeights'] || '').matchAll(/([LVGTAP]):([\d.]+)/g)) w11[m[1]] = Number(m[2])
  sameSet(Object.keys(w561), ['L', 'V', 'G', 'T', 'A', 'P'], '§5.6.1 通道表解析结果')
  for (const ch of ['L', 'V', 'G', 'T', 'A', 'P']) {
    eq(w11[ch], w561[ch], `§11 通道 ${ch} vs §5.6.1 表`)
    eq(C.CHANNEL_WEIGHTS[ch], w561[ch], `实现通道 ${ch} vs §5.6.1 表`)
  }
})
t('交叉锚 衰减参数：§5.3 公式 = §11 = 实现（alpha / reviewDiscount / rFloor）', () => {
  eq(p11num('memory.decay', 'alpha'), D.alpha, '§11 alpha vs §5.3 公式')
  eq(p11num('memory.decay', 'reviewDiscount'), D.reviewDiscount, '§11 reviewDiscount vs §5.3')
  eq(p11num('memory.decay', 'rFloor'), D.rFloor, '§11 rFloor vs §5.3 地板')
  const d = getParam('memory.decay')
  eq(d.alpha, D.alpha, '实现 alpha')
  eq(d.reviewDiscount, D.reviewDiscount, '实现 reviewDiscount')
  eq(d.rFloor, D.rFloor, '实现 rFloor')
})
t('交叉锚 门限：§5.1 = §11 = 实现', () => {
  eq(p11num('memory.gate', 'threshold'), D.gateThreshold, '§11 threshold vs §5.1 阈值')
  eq(getParam('memory.gate').threshold, D.gateThreshold, '实现 threshold vs §5.1')
})
t('交叉锚 生命周期：§5.7 = §11 = 实现（180 / 90 / 3）', () => {
  eq(p11num('memory.lifecycle', 'dormantAfterDays'), D.dormantDays, '§11 180 vs §5.7')
  eq(p11num('memory.lifecycle', 'archiveAfterDays'), D.archiveDays, '§11 90 vs §5.7')
  eq(p11num('memory.lifecycle', 'restoreMaxItems'), D.restoreMax, '§11 3 vs §5.7')
  const p = getParam('memory.lifecycle')
  eq(p.dormantAfterDays, D.dormantDays, '实现 180')
  eq(p.archiveAfterDays, D.archiveDays, '实现 90')
  eq(p.restoreMaxItems, D.restoreMax, '实现 3')
})
t('交叉锚 半衰期：§5.3 H 表 = §11 = 实现（7 类逐项）', () => {
  const h11 = {}
  for (const m of (p11['memory.half_life'] || '').matchAll(/([a-z]+)\s+(∞|\d+)/g)) h11[m[1]] = m[2] === '∞' ? Infinity : Number(m[2])
  sameSet(Object.keys(h11), Object.keys(D.docH), '§11 H 表的类型 vs §5.3 表')
  const impl = getParam('memory.half_life')
  for (const [type, H] of Object.entries(D.docH)) {
    eq(h11[type], H, `§11 half_life.${type} vs §5.3`)
    eq(impl[type], H, `实现 half_life.${type}`)
  }
})
t('交叉锚 模糊通道：§11 memory.fuzzy = 实现', () => {
  eq(p11num('memory.fuzzy', 'maxItems'), 1, '§11 maxItems')
  eq(p11num('memory.fuzzy', 'maxChars'), 160, '§11 maxChars')
  eq(getParam('memory.fuzzy').maxItems, 1, '实现 maxItems')
  eq(getParam('memory.fuzzy').maxChars, 160, '实现 maxChars')
})

/* ══════════════════════════ 结果 ══════════════════════════ */
const total = pass + fail
console.log('\n' + '─'.repeat(60))
if (fail) {
  console.log('失败清单：')
  for (const f of failures) console.log(`  · [${f.section}] ${f.name}\n      ${f.msg}`)
}
console.log(`断言总数 ${total}`)
console.log(`结果：${pass} 通过 / ${fail} 失败`)
if (fail) process.exit(1)
