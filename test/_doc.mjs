/**
 * 测试共用的文档加载器
 *
 * 审核指出：4 个测试都"自动挑目录里版本号最大的 md"，一旦出现 v3.3 草稿，
 * 判据会静默换锚（测试仍绿但已不是在设计基准上）。这里**钉死版本**。
 *
 * 定位规则（工程迁到新仓 `PersonalMemory` 后的修订）：
 *   · 仓库根 = `test/` 的上一级（旧布局是 `mind-persona/next/test`，浅了一层）
 *   · 设计文档 = **仓库根**下的 `心智系统-总体设计-<PINNED_DOC_VERSION>.md`
 *   · 仍然**只认钉死的版本**：不 glob、不取最大版本；缺了就报错并列出找过的路径
 *   · `--doc=<path>` 可显式覆盖（换基准时用，且必须在命令行留下痕迹）
 *
 * 为什么不用"向上逐级找 .git"：那会把"仓库根"变成运行时发现的变量。
 * 一旦上层目录里存在另一个 `*.git`（例如把本仓放进一个更大的 monorepo），
 * 锚点就会静默漂到别的地方——这正是本文件存在的理由。固定"test/ 的上一级"，
 * 位置错了会**立刻报错并列出路径**，而不是悄悄读另一份文档。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** 仓库根：`test/` 的上一级（新仓布局） */
export const REPO = path.resolve(HERE, '..')
/** 兼容旧名字：旧测试里用到 WORKSPACE 的地方按仓库根处理 */
export const WORKSPACE = REPO

/** 钉死的设计版本：换基准必须显式改这里，不允许"取最大版本" */
export const PINNED_DOC_VERSION = 'v3.2.8'

/** 会依次尝试的路径（顺序即优先级；报错时原样列出，便于换环境排查） */
function candidatePaths() {
  const name = `心智系统-总体设计-${PINNED_DOC_VERSION}.md`
  return [
    path.join(REPO, name), // 新仓：文档在仓库根
    path.join(HERE, name), // 退一步：文档与 test 同级（有人把文档放进 test/ 的情况）
  ]
}

export function loadPinnedDoc() {
  const arg = process.argv.find((a) => a.startsWith('--doc='))
  if (arg) {
    const p = path.resolve(arg.slice('--doc='.length))
    if (!fs.existsSync(p)) throw new Error(`--doc 指定的文件不存在：${p}`)
    const name = path.basename(p)
    if (!name.includes(PINNED_DOC_VERSION)) {
      throw new Error(`--doc 指向的文档不是钉死版本 ${PINNED_DOC_VERSION}：${name}（换基准请同时改 PINNED_DOC_VERSION）`)
    }
    return { path: p, name, text: fs.readFileSync(p, 'utf8') }
  }
  const tried = candidatePaths()
  for (const p of tried) {
    if (fs.existsSync(p)) return { path: p, name: path.basename(p), text: fs.readFileSync(p, 'utf8') }
  }
  throw new Error(
    [
      `钉死的设计文档不存在（${PINNED_DOC_VERSION}，不允许自动改挑其它版本）。`,
      '找过的路径：',
      ...tried.map((p, i) => `  ${i + 1}) ${p}`),
      `仓库根（test/ 的上一级）：${REPO}`,
      '若工程又换了布局，请改本文件的 REPO 定义；换设计基准请改 PINNED_DOC_VERSION。',
      '临时指定可用：node <test> --doc=<绝对路径>（文件名必须含钉死版本号）。',
    ].join('\n'),
  )
}

/** 取章节切片：从 start 到 end（找不到则到文末） */
export function section(text, startMarker, endMarker) {
  const i = text.indexOf(startMarker)
  if (i < 0) return ''
  const j = endMarker ? text.indexOf(endMarker, i + startMarker.length) : -1
  return text.slice(i, j > 0 ? j : text.length)
}
