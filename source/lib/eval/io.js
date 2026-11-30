/** v42 评测脚本共用的文件读写与适配器加载（离线；不内置任何模型调用）。 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** 读 JSONL：返回 {rows, badLines}，坏行只计数，不静默丢弃也不猜内容。 */
export function readJsonl(file) {
  const rows = []
  let badLines = 0
  for (const line of fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue
    try { rows.push(JSON.parse(line)) } catch { badLines += 1 }
  }
  return { rows, badLines }
}

/** 先按整份 JSON 读；失败再按 JSONL 读。用于「一批报告」 vs 「一行一题」两种格式。 */
export function readJsonOrJsonl(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  try { return { ok: true, value: JSON.parse(text) } } catch { /* fall through */ }
  const { rows, badLines } = readJsonl(file)
  return { ok: badLines === 0, value: rows, badLines }
}

export function writeJson(file, value) {
  if (!file) return
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

/**
 * 加载外置 complete 适配器（唯一可能联网的入口，默认不启用）：
 * 模块需 `export default async function complete({system, user, signal})` 或 `export const complete`。
 */
export async function loadCompleteAdapter(spec) {
  const file = path.resolve(spec)
  if (!fs.existsSync(file)) throw new Error(`适配器不存在：${file}`)
  const mod = await import(pathToFileURL(file).href)
  const complete = mod.default ?? mod.complete
  if (typeof complete !== 'function') throw new Error('适配器必须导出 complete({system,user,signal})')
  return complete
}

/** 统一的 CLI 参数读取：`--k v` / `--flag`。 */
export function makeArgv(argv = process.argv.slice(2)) {
  return {
    has: (name) => argv.includes('--' + name),
    val: (name, fallback = undefined) => {
      const i = argv.indexOf('--' + name)
      return i >= 0 ? argv[i + 1] : fallback
    },
    int: (name, fallback = 0) => {
      const raw = argv.indexOf('--' + name) >= 0 ? argv[argv.indexOf('--' + name) + 1] : undefined
      if (raw === undefined) return fallback
      const n = Number(raw)
      if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} 必须是非负整数，实际 ${raw}`)
      return n
    },
  }
}
