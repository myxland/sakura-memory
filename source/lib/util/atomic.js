/**
 * 原子写与可恢复追加：文件层唯一写入口。
 *
 * 设计依据：v4.0 §5.2（写入协议：先追加 JSONL 再幂等投影）、§10.5（损坏另存原件）、
 * §10.7（尾部损坏检测）、附录 E（事件行为单行 JSON）。
 *
 * 约束：
 * - 事件流只追加，绝不改写；半行/截断必须可检测。
 * - 任何"写失败"不得静默：返回明确结果，由上层决定回执。
 * - 不做多写者 CAS（那是锁的职责，见 lib/sys/lock.js）。
 */

import fs from 'node:fs'
import path from 'node:path'

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

export function exists(p) {
  try {
    fs.accessSync(p)
    return true
  } catch {
    return false
  }
}

export function statSafe(p) {
  try {
    return fs.statSync(p)
  } catch {
    return null
  }
}

/** 尽力 fsync 目录（rename 后保证目录项落盘；不支持时忽略） */
function fsyncDirBestEffort(dir) {
  let fd
  try {
    fd = fs.openSync(dir, 'r')
    fs.fsyncSync(fd)
  } catch {
    // Windows 不支持对目录 fsync；这是已知限制，不视为失败
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * 原子写：tmp → fsync → rename。
 * @param {string} filePath
 * @param {string|Buffer} data
 * @param {{mode?: number}} [opts]
 */
export function writeAtomic(filePath, data, opts = {}) {
  const dir = path.dirname(filePath)
  ensureDir(dir)
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`)
  const mode = opts.mode ?? 0o600
  let fd
  try {
    fd = fs.openSync(tmp, 'wx', mode)
    fs.writeFileSync(fd, data)
    fs.fsyncSync(fd)
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
  fs.renameSync(tmp, filePath)
  try {
    fs.chmodSync(filePath, mode)
  } catch {
    /* Windows 上 chmod 语义有限 */
  }
  fsyncDirBestEffort(dir)
  return filePath
}

/** 原子写 JSON（稳定缩进，便于人读与 diff） */
export function writeJsonAtomic(filePath, value, opts = {}) {
  return writeAtomic(filePath, JSON.stringify(value, null, 2) + '\n', opts)
}

/**
 * 追加一行并 fsync。
 * 返回 { ok, bytes, error }
 */
export function appendLineSync(filePath, line) {
  const dir = path.dirname(filePath)
  ensureDir(dir)
  const text = line.endsWith('\n') ? line : `${line}\n`
  let fd
  try {
    fd = fs.openSync(filePath, 'a+', 0o600)
    fs.writeSync(fd, text)
    fs.fsyncSync(fd)
    return { ok: true, bytes: Buffer.byteLength(text), error: null }
  } catch (error) {
    return { ok: false, bytes: 0, error }
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {
        /* ignore */
      }
    }
  }
}

/** 追加一个 JSON 对象为单行（不换行包裹、不做美化） */
export function appendJsonLineSync(filePath, obj) {
  let text
  try {
    text = JSON.stringify(obj)
  } catch (error) {
    return { ok: false, bytes: 0, error }
  }
  if (text.includes('\n')) {
    return { ok: false, bytes: 0, error: new Error('单行 JSON 不得包含换行') }
  }
  return appendLineSync(filePath, text)
}

/**
 * 容错读取行：返回完整行 + 尾部损坏信息。
 * 判据（§10.7-4）：截断尾行 / 半行 / 解析失败 → 标记损坏，不整库不可读。
 * @returns {{lines: string[], truncatedTail: string|null, bytes: number}}
 */
export function readLinesTolerant(filePath) {
  let buf
  try {
    buf = fs.readFileSync(filePath)
  } catch {
    return { lines: [], truncatedTail: null, bytes: 0 }
  }
  const text = buf.toString('utf8')
  if (text.length === 0) return { lines: [], truncatedTail: null, bytes: buf.length }
  const endsWithNewline = text.endsWith('\n')
  const parts = text.split('\n')
  let truncatedTail = null
  if (!endsWithNewline) truncatedTail = parts.pop() ?? null
  else parts.pop() // 末尾空串
  const lines = parts.filter((l) => l.length > 0)
  return { lines, truncatedTail, bytes: buf.length }
}

/** 逐行 JSON 解析；返回解析成功项与坏行索引（坏行不阻断其他行） */
export function readJsonLines(filePath) {
  const { lines, truncatedTail, bytes } = readLinesTolerant(filePath)
  const items = []
  const badLines = []
  lines.forEach((line, idx) => {
    try {
      items.push(JSON.parse(line))
    } catch {
      badLines.push({ index: idx, line })
    }
  })
  return { items, badLines, truncatedTail, bytes, totalLines: lines.length }
}

/** 读不出的文件另存原件（§10.5：不得就地覆盖） */
export function quarantineFile(filePath, stamp = Date.now()) {
  if (!exists(filePath)) return null
  const target = `${filePath}.corrupt-${stamp}`
  try {
    fs.renameSync(filePath, target)
    return target
  } catch {
    return null
  }
}

/** 删除文件（幂等；删除是物理删除，不在这里做墓碑） */
export function removeFileSync(filePath) {
  try {
    fs.unlinkSync(filePath)
    return true
  } catch (error) {
    if (error && error.code === 'ENOENT') return true
    return false
  }
}

/** 列出目录内文件（不存在返回空数组） */
export function listFiles(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => path.join(dir, d.name))
  } catch {
    return []
  }
}

/** 递归求目录体积（用于容量监控，§10.7-2） */
export function dirUsage(dir) {
  let bytes = 0
  let files = 0
  const walk = (d) => {
    let entries
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) {
        const st = statSafe(p)
        if (st) {
          bytes += st.size
          files += 1
        }
      }
    }
  }
  walk(dir)
  return { bytes, files }
}
