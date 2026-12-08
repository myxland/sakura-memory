#!/usr/bin/env node
/**
 * 宿主挂载验证（D-012）：用**宿主的真实 `defineTool`**（从 DSH 安装目录导入）验证我们的
 * 8 个工具规格能通过它的校验与 schema 转换，并用忠实的 `systemPrompt` 替身验证段落注册。
 *
 * 用法：node test/accept/host-mount.mjs [--dsh <路径>]
 * 退出码：0 全通过；1 有失败。
 *
 * 说明（诚实边界）：
 * - `defineTool` 是**真实实现**（`@deepseek-ai/dsh-tools`）；
 * - `systemPrompt` 是**替身**（只实现 section/getSectionOrder 与已知槽位 order），
 *   因为真实 Service 需要完整 Cordis 作用域；这一点登记在 DEVIATIONS D-018。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_DSH = (() => {
  const cands = [
    process.env.DSH_HOST_ROOT,
    path.join(process.env.TEMP ?? "/tmp", "dsh-host-real", "dsh", "node_modules", "@deepseek-ai"),
    "D:\\SoftWare\\DeepSeek\\resources\\app\\dsh\\node_modules\\@deepseek-ai",
  ].filter(Boolean)
  for (const c of cands) {
    try {
      if (fs.existsSync(path.join(c, "dsh-tools", "lib", "index.js"))) return c
    } catch {}
  }
  return cands[cands.length - 1]
})()

function arg(name, fallback) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : fallback
}

const rows = []
const check = async (id, label, fn) => {
  try {
    const detail = await fn()
    rows.push({ id, label, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, label, status: 'fail', detail: error.message })
  }
}

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg)
}

const dshRoot = arg('--dsh', DEFAULT_DSH)
const toolsEntry = path.join(dshRoot, 'dsh-tools', 'lib', 'index.js')

// ── 1. 导入宿主真实的 defineTool ───────────────────────────
let hostDefineTool = null
await check('HOST-1', '导入宿主真实 defineTool', async () => {
  assert(fs.existsSync(toolsEntry), `找不到宿主包：${toolsEntry}`)
  const mod = await import(pathToFileURL(toolsEntry).href)
  assert(typeof mod.defineTool === 'function', '宿主包未导出 defineTool')
  hostDefineTool = mod.defineTool
  return `${path.basename(path.dirname(path.dirname(toolsEntry)))} → defineTool 可用`
})

// ── 2. 我们的工具规格能被真实 defineTool 接受 ───────────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hostmount-'))
const dataDir = path.join(tmp, 'data')
const keystore = path.join(tmp, 'keys')
let plugin = null
let toolObjects = []
let sections = []

await check('HOST-2', '10 个工具规格通过真实 defineTool 校验', async () => {
  plugin = await import('../../lib/index.js')
  const { createMind } = await import('../../lib/api.js')
  const mind = createMind({ dataDir, keystore, tz: 'Asia/Hong_Kong' })
  const specs = plugin.toolSpecs({ mind })
  assert(specs.length === 11, `工具数应为 11，实际 ${specs.length}`)
  for (const spec of specs) {
    const tool = hostDefineTool(spec)
    assert(typeof tool.name === 'string' && tool.name, '工具缺 name')
    assert(typeof tool.description === 'string' && tool.description.length > 0, `${spec.name} 缺 description`)
    assert(tool.parameters && tool.parameters.type === 'object', `${spec.name} 参数未转换成 JSON Schema`)
    assert(tool.parameters.properties && Object.keys(tool.parameters.properties).length >= 0, `${spec.name} 缺 properties`)
    assert(typeof tool.execute === 'function', `${spec.name} 缺 execute`)
    assert(typeof tool.output?.render === 'function', `${spec.name} 缺 output.render`)
    assert(tool.output.schema && tool.output.schema.type === 'object', `${spec.name} 输出 schema 非 object`)
    toolObjects.push(tool)
  }
  mind.close()
  return `${specs.length} 个工具全部通过（参数与输出 schema 已由宿主转换）`
})

// ── 2b. 真实 tools.register 也会校验（defineTool 本身不校验输出 schema）──
// 2026-11-18 实测：输出 schema 写成 `{ok:{type:'boolean',required:true}}` 时，
// defineTool 静默通过，直到 tools.register 才抛「required is not supported」——
// 而 register 抛错会让插件在真实 DSH 里**装不上任何工具**。这条用例专门堵这个洞。
await check('HOST-2b', '插件能在真实服务上完整挂载：10 个工具注册成功（含输出 schema DSL 校验）', async () => {
  const { Context } = await import(pathToFileURL(path.join(dshRoot, 'cordis', 'lib', 'index.js')).href)
  const { SystemPrompt } = await import(pathToFileURL(path.join(dshRoot, 'dsh-system-prompt', 'lib', 'index.js')).href)
  const toolsMod = await import(pathToFileURL(toolsEntry).href)
  const ToolsService = toolsMod.default ?? toolsMod.ToolsService
  assert(typeof ToolsService === 'function', '宿主未导出 ToolsService')
  const { NativeToolExecutor } = await import(pathToFileURL(path.join(dshRoot, 'dsh-tool-executor-native', 'lib', 'index.js')).href)
  const ctx = new Context()
  new SystemPrompt(ctx, { includeHarnessIdentity: false })
  const ts = new ToolsService(ctx)
  ts.setExecutor(new NativeToolExecutor(ctx))
  // 让插件用宿主真实 defineTool（而不是替身）
  process.env.DSH_MIND_TOOLS_MODULE = toolsEntry
  try {
    const mounted = await plugin.apply(ctx, { dataDir, keystore, tz: 'Asia/Hong_Kong', cards: { enabled: false } })
    assert(mounted.mounted.defineTool === 'host', `defineTool 应来自宿主，实际 ${mounted.mounted.defineTool}`)
    assert(mounted.mounted.tools === 11, `应注册 11 个工具，实际 ${mounted.mounted.tools}`)
    const schemas = ts.schemas() ?? []
    assert(schemas.length >= 9, `注册表应导出至少 9 个 schema，实际 ${schemas.length}`)
    mounted.mind.close()
    return `plugin.apply 成功：tools=11（host defineTool）；注册表导出 ${schemas.length} 个 schema`
  } finally {
    delete process.env.DSH_MIND_TOOLS_MODULE
  }
})

// ── 3. 真实 defineTool 的参数校验会拒绝坏输入 ───────────────
await check('HOST-3', '真实 defineTool 会拒绝坏参数（证明校验真的生效）', async () => {
  const recall = toolObjects.find((t) => t.name === 'mind_recall')
  assert(recall, '找不到 mind_recall')
  const required = recall.parameters.required ?? []
  assert(required.includes('query'), `parameters.required 应含 query，实际 ${JSON.stringify(required)}`)
  let threw = false
  try {
    await recall.execute({}, {})
  } catch (error) {
    threw = true
    assert(/query/i.test(error.message), `错误信息应提到 query，实际：${error.message}`)
  }
  assert(threw, '缺必填参数时 execute 必须抛错')
  return '缺 query 时被宿主校验拦下'
})

// ── 4. 挂载到忠实替身 ctx：段落与工具都注册 ─────────────────
await check('HOST-4', 'apply() 在宿主形状的 ctx 上完成挂载', async () => {
  sections = []
  const registered = []
  const orders = { DEPLOYMENT_PERSONA_PREFIX: 0, DEPLOYMENT_PERSONA_SUFFIX: 10200 }
  const ctx = {
    tools: { register: (t) => registered.push(t) },
    systemPrompt: {
      section: (s) => {
        sections.push(s)
        return () => {
          sections = sections.filter((x) => x !== s)
        }
      },
      getSectionOrder: (n) => orders[n],
    },
    effect: (fn) => {
      const dispose = fn()
      return () => (typeof dispose === 'function' ? dispose() : undefined)
    },
    set: () => {},
  }
  const mountedResult = await plugin.apply(ctx, { dataDir, keystore, identity: { name: '豆豆' }, cards: { enabled: false } })
  assert(mountedResult.mounted.tools === 11, `应注册 11 个工具，实际 ${mountedResult.mounted.tools}`)
  assert(registered.length === 11, `ctx.tools.register 调用次数应为 11，实际 ${registered.length}`)
  assert(sections.length === 2, `应注册 2 个段落，实际 ${sections.length}`)
  const prefix = sections.find((s) => s.name === plugin.SECTIONS.prefix)
  const tail = sections.find((s) => s.name === plugin.SECTIONS.tail)
  assert(prefix && tail, '段名不符')
  assert(prefix.order === 0, `前缀 order 应为 0，实际 ${prefix.order}`)
  assert(tail.order === 10200, `尾部 order 应为 10200，实际 ${tail.order}`)
  assert(prefix.text.length > 0, '前缀内容不应为空（人格文档）')
  assert(!/^deployment:/.test(prefix.name), '不得占用部署人格的段名')
  mountedResult.mind.close()
  return `tools=11，sections=[${prefix.name}@${prefix.order}, ${tail.name}@${tail.order}]，前缀 ${prefix.text.length} 字`
})

// ── 5. 工具名不与宿主既有工具冲突 ───────────────────────────
await check('HOST-5', '工具名不撞宿主既有工具', async () => {
  const names = toolObjects.map((t) => t.name)
  assert(new Set(names).size === names.length, '工具名重复')
  // 宿主既有工具名可从官方插件目录里取（model 侧名字）
  const official = ['bash', 'pwsh', 'read', 'write', 'edit', 'glob', 'grep', 'todo_write', 'web_search', 'web_fetch', 'present', 'skill', 'subagent', 'schedule_create', 'goal']
  const clash = names.filter((n) => official.includes(n))
  assert(clash.length === 0, `与宿主既有工具重名：${clash.join(',')}`)
  assert(names.every((n) => n.startsWith('mind_')), '我们的工具应统一 mind_ 前缀')
  return `${names.length} 个名字全部以 mind_ 开头且不冲突`
})

// ── 6. 工具执行真的能跑通（用替身定义但真实 mind） ──────────
await check('HOST-6', '经宿主 defineTool 包装后能真实执行', async () => {
  plugin = await import('../../lib/index.js')
  const { createMind } = await import('../../lib/api.js')
  const mind = createMind({ dataDir, keystore, tz: 'Asia/Hong_Kong' })
  const specs = plugin.toolSpecs({ mind })
  const wrapped = specs.map((s) => hostDefineTool(s))
  const remember = wrapped.find((t) => t.name === 'mind_remember')
  const recall = wrapped.find((t) => t.name === 'mind_recall')
  const forgot = wrapped.find((t) => t.name === 'mind_forget')

  const r1 = await remember.execute({ text: '我家猫叫豆豆', gist: '猫叫豆豆', sensitivity: 'normal' }, {})
  assert(r1.ok === true, `remember 应成功：${r1.text}`)
  const r2 = await recall.execute({ query: '豆豆', k: 3 }, {})
  assert(r2.ok === true && r2.text.includes('豆豆'), `recall 应命中：${r2.text}`)
  const id = JSON.parse(r2.text).hits?.[0]?.id
  if (id) {
    const r3 = await forgot.execute({ id, hard: true }, {})
    assert(r3.ok === true, `forget 应成功：${r3.text}`)
  }
  // 故意触发失败路径：空 query
  const r4 = await recall.execute({ query: '', k: 3 }, {})
  assert(r4.ok === true || r4.ok === false, '失败路径应返回统一信封而不是抛出')
  mind.close()
  return `remember→recall→forget 全链路可执行；结果统一为 {ok,text} 信封`
})

// Windows 上 SQLite 文件可能仍被占用；清理失败不应掩盖用例结果
try {
  fs.rmSync(tmp, { recursive: true, force: true })
} catch {
  /* 留给系统临时目录清理 */
}

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 宿主挂载验证（D-012）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.label} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)

const outFile = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'out', 'host-mount.json')
fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify({ summary, rows }, null, 2))
process.exit(summary.fail > 0 ? 1 : 0)
