#!/usr/bin/env node
/**
 * 714 内存评测适配器（Ornn8/chat-memory-benchmark 六人物 714 题）。
 *
 * 它只做「适配 + 校验 + 导出/判分」，不内置模型调用：
 *   1) --download   从 GitHub raw 下载 manifest/714 输入/6 份历史/答案，按 SHA256 校验并缓存；
 *   2) --verify     离线校验：manifest 哈希、每题 history 哈希、轮次顺序、时间顺序、cutoff；
 *   3) --export f   导出 prompt（系统基础人格 + 该题可用的历史 + 当前问题）为 JSONL，交给外部模型；
 *   4) --answers f  读取外部模型答案 JSONL（{id, answer}），用答案键判分并输出分人物/总成绩。
 *
 * 用法：
 *   node scripts/eval-714.mjs --download
 *   node scripts/eval-714.mjs --verify
 *   node scripts/eval-714.mjs --export prompts.jsonl            # 可选 --limit 20
 *   node scripts/eval-714.mjs --answers answers.jsonl --report report.json
 *
 * 数据许可：仓库自编代码/文档/虚构示例为 MIT；答案键仅供本地评测，不随本仓库分发。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const BASE = 'https://raw.githubusercontent.com/Ornn8/chat-memory-benchmark/main/datasets/natural-timegrid-20261101-v2'
const PERSONAS = ['P01', 'P12', 'P14', 'P16', 'P17', 'P20']
const FILES = ['manifest.json', 'exam-inputs.jsonl', 'review-only/answer-key.jsonl', ...PERSONAS.map((p) => `histories/${p}.jsonl`)]
const ROOT = process.env.DSH_714_DIR || path.join(process.cwd(), '.cache', '714')

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const readJsonl = (file) => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map((s) => JSON.parse(s))

export async function download({ root = ROOT } = {}) {
  fs.mkdirSync(path.join(root, 'histories'), { recursive: true })
  fs.mkdirSync(path.join(root, 'review-only'), { recursive: true })
  const made = []
  for (const rel of FILES) {
    const res = await fetch(`${BASE}/${rel}`)
    if (!res.ok) throw new Error(`下载失败 ${rel}: HTTP ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (rel !== 'manifest.json') {
      // manifest 先到，校验放在 verify
    }
    fs.writeFileSync(path.join(root, rel), buf)
    made.push(rel)
  }
  return { ok: true, root, files: made }
}

export function verify({ root = ROOT } = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'))
  for (const [rel, expected] of Object.entries(manifest.file_sha256)) {
    if (rel === 'read_exam.py') continue
    const file = path.join(root, rel)
    if (!fs.existsSync(file)) throw new Error(`缺文件：${rel}`)
    const actual = sha256(fs.readFileSync(file))
    if (actual !== expected) throw new Error(`哈希不符：${rel}`)
  }
  const inputs = readJsonl(path.join(root, 'exam-inputs.jsonl'))
  if (inputs.length !== manifest.strict_timegrid_instances) throw new Error(`题数不符：${inputs.length} != ${manifest.strict_timegrid_instances}`)
  if (new Set(inputs.map((r) => r.id)).size !== inputs.length) throw new Error('有重复 id')
  for (const r of inputs) {
    const allowed = ['id', 'persona', 'history_file', 'history_sha256', 'now', 'cutoff_turn', 'question']
    if (JSON.stringify(Object.keys(r).sort()) !== JSON.stringify([...allowed].sort())) throw new Error(`字段异常：${r.id}`)
    if (!PERSONAS.includes(r.persona)) throw new Error(`人物异常：${r.persona}`)
    if (r.history_file !== `histories/${r.persona}.jsonl`) throw new Error(`跨人物历史：${r.id}`)
    const hp = path.join(root, r.history_file)
    if (sha256(fs.readFileSync(hp)) !== r.history_sha256) throw new Error(`历史哈希不符：${r.id}`)
    const history = readJsonl(hp)
    if (history.some((x, i) => x['轮次'] !== i + 1)) throw new Error(`轮次不连续：${r.id}`)
    const times = history.map((x) => Date.parse(x['逻辑时间']))
    if (times.some((t, i) => i > 0 && t < times[i - 1])) throw new Error(`时间倒序：${r.id}`)
    const now = Date.parse(r.now)
    const cutoff = history.filter((x) => Date.parse(x['逻辑时间']) <= now).length
    if (cutoff !== r.cutoff_turn) throw new Error(`cutoff 不符：${r.id}`)
  }
  return { ok: true, instances: inputs.length, personas: PERSONAS.length, root }
}

/** 取某题在 cutoff 前的历史（只保留原始消息）。 */
export function historyFor(root, record) {
  const history = readJsonl(path.join(root, record.history_file))
  return history
    .filter((x) => Date.parse(x['逻辑时间']) <= Date.parse(record.now))
    .map((x) => ({ turn: x['轮次'], time: x['逻辑时间'], user: x['用户消息'], assistant: x['助手回复'] }))
}

function normalize(s) {
  return String(s ?? '').toLowerCase().replace(/\s+/g, '').replace(/[，。！？、；：""''（）()\[\]{}]/g, '')
}

export function grade({ root = ROOT, answers, reportFile } = {}) {
  const key = readJsonl(path.join(root, 'review-only/answer-key.jsonl'))
  const byId = new Map(key.map((k) => [String(k.id), k]))
  const rows = []
  const answerMap = new Map()
  for (const a of answers) answerMap.set(String(a.id), a.answer ?? a.text ?? a.response ?? '')
  for (const [id, k] of byId) {
    const expected = k.answer ?? k.expected ?? k.answers ?? k.reference ?? ''
    const got = answerMap.get(id)
    if (got === undefined) continue
    const expList = Array.isArray(expected) ? expected : [expected]
    const ok = expList.some((e) => normalize(got) === normalize(e) || (normalize(e).length >= 4 && normalize(got).includes(normalize(e))))
    rows.push({ id, persona: k.persona ?? null, ok })
  }
  const total = rows.length
  const pass = rows.filter((r) => r.ok).length
  const byPersona = {}
  for (const r of rows) {
    const p = r.persona ?? 'unknown'
    byPersona[p] = byPersona[p] ?? { total: 0, pass: 0 }
    byPersona[p].total += 1
    if (r.ok) byPersona[p].pass += 1
  }
  const report = { total, pass, accuracy: total ? pass / total : 0, byPersona, unanswered: key.length - total }
  if (reportFile) fs.writeFileSync(reportFile, JSON.stringify(report, null, 2))
  return report
}

/** 导出评测 prompt（系统基础人格 + 历史 + 当前问题）。 */
export function exportPrompts({ root = ROOT, out, limit = 0 } = {}) {
  const inputs = readJsonl(path.join(root, 'exam-inputs.jsonl'))
  const rows = []
  for (const r of inputs.slice(0, limit > 0 ? limit : inputs.length)) {
    const history = historyFor(root, r)
    const lines = history.map((h) => `用户：${h.user}\n她：${h.assistant}`).join('\n\n')
    rows.push({
      id: r.id,
      persona: r.persona,
      now: r.now,
      question: r.question,
      prompt: `${lines}\n\n现在（${r.now}）用户说：${r.question}`,
    })
  }
  if (out) fs.writeFileSync(out, rows.map((x) => JSON.stringify(x)).join('\n'))
  return { count: rows.length, out }
}

async function main() {
  const args = process.argv.slice(2)
  const has = (k) => args.includes(k)
  const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
  if (has('--download')) console.log(JSON.stringify(await download({ root: val('--root') })))
  else if (has('--verify')) console.log(JSON.stringify(verify({ root: val('--root') })))
  else if (has('--export')) {
    const answers = null
    console.log(JSON.stringify(exportPrompts({ root: val('--root'), out: val('--export'), limit: Number(val('--limit') ?? 0) })))
  } else if (has('--answers')) {
    const answers = readJsonl(val('--answers'))
    console.log(JSON.stringify(grade({ root: val('--root'), answers, reportFile: val('--report') }), null, 2))
  } else {
    console.log('用法：--download | --verify | --export prompts.jsonl [--limit N] | --answers a.jsonl [--report r.json]')
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((e) => { console.error(String(e.message ?? e)); process.exit(1) })
}
