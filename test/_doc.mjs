/**
 * 测试共用的文档加载器
 *
 * 审核指出：4 个测试都"自动挑目录里版本号最大的 md"，一旦出现 v3.3 草稿，
 * 判据会静默换锚（测试仍绿但已不是在设计基准上）。这里**钉死版本**。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO = path.resolve(HERE, '..', '..')
export const WORKSPACE = path.resolve(REPO, '..')

/** 钉死的设计版本：换基准必须显式改这里，不允许"取最大版本" */
export const PINNED_DOC_VERSION = 'v3.2.6'

export function loadPinnedDoc() {
  const arg = process.argv.find((a) => a.startsWith('--doc='))
  if (arg) {
    const p = arg.slice(6)
    if (!fs.existsSync(p)) throw new Error(`--doc 指定的文件不存在：${p}`)
    return { path: p, name: path.basename(p), text: fs.readFileSync(p, 'utf8') }
  }
  const name = `心智系统-总体设计-${PINNED_DOC_VERSION}.md`
  const p = path.join(WORKSPACE, name)
  if (!fs.existsSync(p)) {
    throw new Error(`钉死的设计文档不存在：${p}（不允许自动改挑其它版本）`)
  }
  return { path: p, name, text: fs.readFileSync(p, 'utf8') }
}

/** 取章节切片：从 start 到 end（找不到则到文末） */
export function section(text, startMarker, endMarker) {
  const i = text.indexOf(startMarker)
  if (i < 0) return ''
  const j = endMarker ? text.indexOf(endMarker, i + startMarker.length) : -1
  return text.slice(i, j > 0 ? j : text.length)
}
