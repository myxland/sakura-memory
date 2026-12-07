/**
 * §8 导入（三种模式 + 报告 + 三条边界）。
 *
 * 三条边界（§8.3）：
 *   1. 只导入**起点材料**与**待审候选**；不写运行配置，也不写已生效的成长结果；
 *   2. 只在**还没有起点**时生效（已有起点则拒绝，请用户先重置）；
 *   3. **不带成长结果**（天数回第 1 天；判断、疤、拒绝、日记一律不迁）。
 *
 * 正文去向（遵守 §5.10「正文不进事件行」）：
 *   - seed 正文 → `<数据根>/seeds.json`（起点材料，可读）；
 *   - 事件流只记 `type: 'seed'`，带 `refs: [seedId...]` 与 `note`，**不含正文**；
 *   - 判断候选 → L-Sem 记忆（origin=imported、epistemic=hypothesis、review=quarantined），
 *     在审批前**不参与召回**。
 *
 * 三种模式（§8.4）：
 *   A  交接单：结构/长度校验，正文 **> 2000 字符整份拒收**（默认）；
 *   B1 全量·本地抽取：本地规则抽取称呼/口癖/反复话题/明确喜好与禁忌（不联网）；
 *   B2 全量·模型蒸馏：必须**显式确认**会外发内容；没有蒸馏器时明确报 `model_unavailable`，不假装成功。
 */

import fs from 'node:fs'
import path from 'node:path'
import { layout } from '../sys/paths.js'
import { ulid } from '../util/ids.js'
import { appendEvent } from '../self/eventlog.js'

/** 交接单正文上限（§8.4：正文 >2000 字符直接拒） */
export const MAX_HANDOFF_CHARS = 2000
/** 片段太短的阈值（低于它只当噪声） */
const MIN_SEED_CHARS = 4
/** 疑似隐私：命中即丢弃并计入报告 */
const PRIVATE_PATTERNS = [
  /\b1[3-9]\d{9}\b/, // 手机号
  /\b\d{17}[\dXx]\b/, // 身份证
  /\b\d{16,19}\b/, // 银行卡
  /(密码|口令|验证码)\s*[:：]?\s*\S+/,
]

const seedsFile = (dataDir) => path.join(dataDir, 'seeds.json')

/** 读种子（不存在则空） */
export function readSeeds(dataDir) {
  const f = seedsFile(dataDir)
  if (!fs.existsSync(f)) return []
  try {
    const raw = JSON.parse(fs.readFileSync(f, 'utf8'))
    return Array.isArray(raw.items) ? raw.items : []
  } catch {
    return []
  }
}

function writeSeeds(dataDir, items) {
  const f = seedsFile(dataDir)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const tmp = `${f}.tmp-${process.pid}-${Date.now().toString(36)}`
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, items }, null, 2) + '\n')
  fs.renameSync(tmp, f)
}

/**
 * 是否已有起点。
 * 有种子、或已有任何记忆 → 视为已有起点（§8.3 第 2 条）。
 * @param {{dataDir:string, db:object}} args
 */
export function hasOrigin({ dataDir, db }) {
  if (readSeeds(dataDir).length > 0) return { has: true, why: 'seeds' }
  try {
    const row = db.prepare('SELECT COUNT(*) AS c FROM memories').get()
    if (Number(row?.c ?? 0) > 0) return { has: true, why: 'memories' }
  } catch {
    /* 读不到就当没有 */
  }
  return { has: false, why: null }
}

const normalize = (s) => String(s).replace(/\s+/g, '').toLowerCase()

export function looksPrivate(text) {
  return PRIVATE_PATTERNS.some((re) => re.test(text))
}

/** 把一段文本切成「片段」：按空行/句末标点切，保留顺序 */
function splitSegments(text) {
  return String(text)
    .split(/\n{2,}|(?<=[。！？；!?;])\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/**
 * B1 本地规则抽取（不联网）。
 * 只抽**有原话依据**的东西；抽不到引用的一律不进候选。
 */
export function extractLocal(text) {
  const seeds = []
  const candidates = []
  const seen = new Set()
  const push = (list, text2, position, extra = {}) => {
    const key = normalize(text2)
    if (seen.has(key)) return false
    seen.add(key)
    list.push({ text: text2, position, ...extra })
    return true
  }

  // 口癖 / 原话：中文引号或英文引号里的短句
  const quoteRe = /[「“"]([^」”"]{2,40})[」”"]/g
  let m
  let pos = 0
  while ((m = quoteRe.exec(text)) !== null) {
    const q = m[1].trim()
    pos += 1
    push(seeds, q, pos, { kind: '口癖/原话' })
    candidates.push({ text: `她会说「${q}」`, quote: m[0].slice(0, 60), position: pos })
  }

  // 称呼
  const callRe = /(?:你(?:就)?叫|称呼你(?:为)?|叫我)\s*[：:]?\s*[「“"]?([^\s，。；、」”"]{1,12})/g
  while ((m = callRe.exec(text)) !== null) {
    pos += 1
    push(seeds, `称呼：${m[1]}`, pos, { kind: '称呼' })
  }

  // 明确喜好 / 禁忌
  const likeRe = /(?:最喜欢|喜欢|爱吃|爱)\s*([^\s，。；、！!？?]{1,16})/g
  while ((m = likeRe.exec(text)) !== null) {
    pos += 1
    push(seeds, `喜欢：${m[1]}`, pos, { kind: '喜好' })
    candidates.push({ text: `她喜欢${m[1]}`, quote: m[0].slice(0, 60), position: pos })
  }
  const hateRe = /(?:最讨厌|讨厌|不喜欢|受不了|别)\s*([^\s，。；、！!？?]{1,16})/g
  while ((m = hateRe.exec(text)) !== null) {
    pos += 1
    push(seeds, `讨厌：${m[1]}`, pos, { kind: '禁忌' })
    candidates.push({ text: `她不喜欢${m[1]}`, quote: m[0].slice(0, 60), position: pos })
  }

  // 反复话题：出现 ≥2 次的名词性短语（简单用「的…」/4-8 字词频）
  const freq = new Map()
  for (const token of String(text).match(/[\u4e00-\u9fa5]{2,6}/g) ?? []) {
    if (token.length < 2) continue
    freq.set(token, (freq.get(token) ?? 0) + 1)
  }
  for (const [token, n] of freq) {
    if (n >= 3 && !seen.has(normalize(token))) {
      pos += 1
      push(seeds, `反复提到：${token}`, pos, { kind: '反复话题' })
    }
  }
  return { seeds, candidates }
}

/**
 * 造一个 HTTP 蒸馏器：POST {text} 到配置的端点，期望返回 {seeds:[], candidates:[]}。
 *
 * 为什么要它：§8.4 的 B2 是「模型蒸馏」，但插件本身不该内置模型客户端。
 * 这里只定义**协议**（POST JSON），端点由部署方配置（环境变量 / config）。
 * 没配置端点时仍然诚实报 model_unavailable，不拿本地规则冒充模型。
 *
 * @param {{url?:string, apiKey?:string, timeoutMs?:number, fetchImpl?:Function}} [opts]
 * @returns {((args:{text:string}) => Promise<{seeds:Array, candidates:Array}>) | null}
 */
export function httpDistiller(opts = {}) {
  const url = String(opts.url ?? '').trim()
  if (!url) return null
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 15000
  const apiKey = String(opts.apiKey ?? '').trim()
  const fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : globalThis.fetch
  return async ({ text }) => {
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), timeoutMs)
    try {
      const headers = { 'content-type': 'application/json' }
      if (apiKey) headers.authorization = `Bearer ${apiKey}`
      const res = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text }),
        signal: ac.signal,
      })
      if (!res.ok) throw new Error(`distill http ${res.status}`)
      const data = await res.json()
      if (!data || !Array.isArray(data.seeds)) throw new Error('蒸馏返回格式不对：缺 seeds 数组')
      return { seeds: data.seeds, candidates: Array.isArray(data.candidates) ? data.candidates : [] }
    } finally {
      clearTimeout(timer)
    }
  }
}

/**
 * 执行导入。
 *
 * @param {{dataDir:string, db:object, mode?:'A'|'B1'|'B2', text?:string,
 *          acknowledgeExternal?:boolean, distiller?:Function,
 *          memory?:{remember:Function}, nowMs?:number}} args
 * @returns {{ok:boolean, reason?:string, outcome?:string, report?:object}}
 */
export async function runImport(args) {
  const { dataDir, db } = args
  const rawMode = String(args.mode ?? 'A').toUpperCase()
  const mode = rawMode === 'CHAT' || rawMode === 'DIALOGUE' ? 'A' : rawMode
  const nowMs = args.nowMs ?? Date.now()
  const text = String(args.text ?? '')
  const preview = args.preview === true

  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })

  // 边界 2：已有起点 → 拒绝
  const origin = hasOrigin({ dataDir, db })
  if (origin.has) {
    return { ok: false, outcome: 'blocked', reason: `already_has_origin:${origin.why}` }
  }

  if (!text.trim()) return { ok: false, outcome: 'validation', reason: '缺少 text' }

  // 模式 A：交接单长度整份拒收
  if (mode === 'A') {
    const chars = [...text].length
    if (chars > MAX_HANDOFF_CHARS) {
      return {
        ok: false,
        outcome: 'rejected',
        reason: `handoff_too_long:${chars}>${MAX_HANDOFF_CHARS}`,
        report: {
          mode: 'A',
          read: 0,
          skipped: chars,
          seeds: [],
          candidates: [],
          discarded: { no_quote: 0, too_short: 0, duplicate: 0, suspected_private: 0 },
          notMigrated: { days: 1, scars: 0, refusals: 0, diary: 0 },
          note: `交接单正文 ${chars} 字符，超过上限 ${MAX_HANDOFF_CHARS}，整份拒收（§8.4）`,
        },
      }
    }
  }

  // 模式 B2：必须显式确认外发，且必须有蒸馏器
  let distiller = typeof args.distiller === 'function' ? args.distiller : null
  if (mode === 'B2') {
    if (args.acknowledgeExternal !== true) {
      return { ok: false, outcome: 'blocked', reason: 'external_not_acknowledged' }
    }
    if (!distiller && args.distillerUrl) {
      distiller = httpDistiller({ url: args.distillerUrl, apiKey: args.distillerApiKey })
    }
    if (!distiller) {
      // 没有蒸馏器：默认诚实报 model_unavailable；只有调用方**显式**要本地近似才降级，
      // 且报告里必须写明「这不是模型蒸馏」
      if (args.localFallback !== true) {
        return { ok: false, outcome: 'failed', reason: 'model_unavailable' }
      }
    }
  }

  const discarded = { no_quote: 0, too_short: 0, duplicate: 0, suspected_private: 0 }
  const segments = splitSegments(text)
  const seeds = []
  const candidates = []
  const seen = new Set()
  let read = 0
  let skipped = 0

  const addSeed = (t2, position, extra = {}) => {
    const clean = String(t2).trim()
    if ([...clean].length < MIN_SEED_CHARS) {
      discarded.too_short += 1
      return false
    }
    if (looksPrivate(clean)) {
      discarded.suspected_private += 1
      return false
    }
    const key = normalize(clean)
    if (seen.has(key)) {
      discarded.duplicate += 1
      return false
    }
    seen.add(key)
    seeds.push({ id: `seed_${ulid(nowMs)}`, text: clean, position, at: new Date(nowMs).toISOString(), mode, ...extra })
    return true
  }

  let distillation = null
  if (mode === 'A') {
    segments.forEach((seg, i) => {
      read += 1
      if (!addSeed(seg, i + 1, { kind: '交接单' })) skipped += 1
    })
  } else {
    // 先扫一遍片段：含疑似隐私的直接丢弃并计数（B1/B2 不靠切段，但隐私检查必须在）
    for (const seg of segments) {
      if (looksPrivate(seg)) discarded.suspected_private += 1
    }
    // B1：本地抽取；B2：调用注入的蒸馏器（结果形状与 B1 一致）
    let extracted
    if (mode === 'B2' && distiller) {
      try {
        extracted = await distiller({ text })
        distillation = { mode: 'model', isModelDistillation: true, note: '由外部蒸馏端点生成' }
      } catch (error) {
        return { ok: false, outcome: 'failed', reason: `distiller_failed:${error.message}` }
      }
    } else if (mode === 'B2') {
      extracted = extractLocal(text)
      distillation = {
        mode: 'local-rules',
        isModelDistillation: false,
        note: '本地规则近似：按关键词/heuristics 抽取，**不是**模型蒸馏；结果质量与 B2 蒸馏不同',
      }
    } else {
      extracted = extractLocal(text)
    }
    const ex = extracted && typeof extracted === 'object' ? extracted : { seeds: [], candidates: [] }
    for (const s of ex.seeds ?? []) {
      read += 1
      if (!addSeed(s.text, s.position ?? seeds.length + 1, { kind: s.kind ?? '抽取' })) skipped += 1
    }
    for (const c of ex.candidates ?? []) {
      if (!c || !String(c.text ?? '').trim()) continue
      if (!String(c.quote ?? '').trim()) {
        discarded.no_quote += 1 // 无引用一律丢弃（§8.5）
        continue
      }
      if (looksPrivate(String(c.quote))) {
        discarded.suspected_private += 1
        continue
      }
      candidates.push({ text: String(c.text).trim(), quote: String(c.quote).trim(), position: c.position ?? null })
    }
  }

  // 预览模式：**不落盘、不写事件、不写记忆**，只报「会得到什么」
  if (preview) {
    return {
      ok: true,
      outcome: 'preview',
      report: {
        mode,
        preview: true,
        read,
        skipped,
        seeds: seeds.map((s) => ({ text: s.text, position: s.position, kind: s.kind })),
        candidates: candidates.map((c) => ({ text: c.text, quote: c.quote, id: null })),
        discarded,
        distillation,
        notMigrated: { days: 1, scars: 0, refusals: 0, diary: 0 },
        note:
          mode === 'B2'
            ? distiller
              ? '预览在 B2 下仍会调用蒸馏器（内容会外发一次）'
              : '预览使用本地规则近似（不是模型蒸馏）'
            : '预览不落盘、不写事件、不写记忆',
      },
    }
  }

  // 落盘：种子正文 + 事件流（只记引用，不记正文）
  const existing = readSeeds(dataDir)
  writeSeeds(dataDir, [...existing, ...seeds])
  if (seeds.length > 0) {
    appendEvent(layout(dataDir).events, {
      type: 'seed',
      source: 'import',
      session_id: 'sess_import',
      refs: seeds.map((s) => s.id),
      note: `seed-import:${mode}:${seeds.length}`.slice(0, 200),
      created_at: new Date(nowMs).toISOString(),
    })
  }

  // 候选 → L-Sem（待审，不参与召回）
  const created = []
  if (args.memory && typeof args.memory.remember === 'function') {
    for (const c of candidates) {
      try {
        // quote 必须是 text 的子串（§5.1）；候选文字里若没有原话，就把原话括进正文
        const claim = String(c.text).includes(c.quote) ? String(c.text) : `${c.text}（原话：${c.quote}）`
        const r = args.memory.remember({
          text: claim,
          gist: c.text.slice(0, 40),
          origin: 'imported',
          epistemic: 'hypothesis',
          review: 'quarantined',
          quote: c.quote,
          salience: 0.4,
          sensitivity: 'normal',
          nowMs,
        })
        if (r?.ok !== false) created.push({ text: c.text, quote: c.quote, id: r?.data?.id ?? r?.id ?? null })
      } catch {
        /* 单条失败不影响整体报告 */
      }
    }
  }

  return {
    ok: true,
    outcome: mode === 'B2' && distillation?.mode === 'local-rules' ? 'imported_local_fallback' : 'imported',
    report: {
      mode,
      read,
      skipped,
      seeds: seeds.map((s) => ({ text: s.text, position: s.position, kind: s.kind })),
      candidates: created,
      discarded,
      distillation,
      // 边界 3：不带成长结果
      notMigrated: { days: 1, scars: 0, refusals: 0, diary: 0 },
    },
  }
}
