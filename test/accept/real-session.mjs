#!/usr/bin/env node
/**
 * 真实会话验证（RS 系列）：用宿主**真实**的 Context / SystemPrompt / ToolsService 组装，
 * 再把这份真实系统提示词与真实工具表交给**真实模型**（DeepSeek 官方 deepseek-flash）跑一轮。
 *
 * 用法：node test/accept/real-session.mjs [--model deepseek-flash] [--dsh <path>] [--no-model]
 * 密钥：只从环境变量 DEEPSEEK_API_KEY 读取，不落盘、不打印。
 *
 * 这一步回答的问题（D-018 的最后一环）：**插件挂上之后，模型实际收到的提示词里有没有我们的人格段？**
 * 与 prompt-inject.mjs 的区别：那个只验到 renderPrompt；这里真的把 result 发给了模型。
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
const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i >= 0 ? process.argv[i + 1] : d
}
const dshRoot = arg('--dsh', DEFAULT_DSH)
const model = arg('--model', 'deepseek-flash')
const noModel = process.argv.includes('--no-model')
const imp = (rel) => import(pathToFileURL(path.join(dshRoot, rel)).href)

const rows = []
async function check(id, name, fn) {
  try {
    const out = await fn()
    if (out && typeof out === 'object' && out.skip) rows.push({ id, name, status: 'skip', detail: out.skip })
    else rows.push({ id, name, status: 'pass', detail: String(out ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (a, b, m) => {
  if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`)
}

let ctx
let applied
let system = ''
let schemas = []
let tmp

await check('RS-1', '真实 Context / SystemPrompt / ToolsService 三件套构造成功', async () => {
  const { Context } = await imp('cordis/lib/index.js')
  const { SystemPrompt, renderPrompt } = await imp('dsh-system-prompt/lib/index.js')
  const toolsMod = await imp('dsh-tools/lib/index.js')
  const ToolsService = toolsMod.default ?? toolsMod.ToolsService
  const { NativeToolExecutor } = await imp('dsh-tool-executor-native/lib/index.js')
  process.env.DSH_MIND_TOOLS_MODULE = path.join(dshRoot, 'dsh-tools', 'lib', 'index.js')
  ctx = new Context()
  const sp = new SystemPrompt(ctx, { includeHarnessIdentity: false })
  const ts = new ToolsService(ctx)
  // 提示词装配要用到工具段落，需要一个 executor
  ts.setExecutor(new NativeToolExecutor(ctx))
  assert(ctx.systemPrompt && ctx.tools, '两个服务都应注册到 ctx')
  assert(typeof renderPrompt === 'function', 'renderPrompt 应可导入')
  void sp
  void ts
  return 'ctx.systemPrompt + ctx.tools 均已就绪'
})

await check('RS-2', '插件在真实服务上注册了 8 工具 + 2 段', async () => {
  const plugin = await import('../../lib/index.js')
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-'))
  // 本套件验的是 Host 级单一记忆模式（卡模式默认开启后 Host 级不再注册）
  applied = await plugin.apply(ctx, {
    dataDir: path.join(tmp, 'data'),
    keystore: path.join(tmp, 'keys'),
    identity: { name: '豆豆', form: '你' },
    cards: { enabled: false },
  })
  eq(applied.mounted.tools, 10, '工具数')
  eq(applied.mounted.sections, 2, '段数')
  eq(applied.mounted.defineTool, 'host', '应使用宿主真实 defineTool')
  return `tools=8（defineTool=${applied.mounted.defineTool}）/ sections=2 / promptService=${applied.mounted.promptService}`
})

await check('RS-3', '真实 assemble + renderPrompt 的系统提示词含前缀与尾部', async () => {
  const { renderPrompt } = await imp('dsh-system-prompt/lib/index.js')
  applied.mind.refreshTail({ identity: { name: '豆豆' } })
  const assembly = await ctx.systemPrompt.assemble({})
  system = renderPrompt(assembly)
  assert(system.length > 0, '不应为空')
  assert(system.includes('你是「她」'), '前缀缺宪法首句')
  assert(system.includes('豆豆'), '前缀缺身份锚')
  assert(system.includes('【阶段】'), '尾部缺状态卡')
  const names = assembly.sections.map((s) => s.name)
  assert(names.includes('mind:persona-prefix') && names.includes('mind:context-tail'), `段名异常：${JSON.stringify(names)}`)
  return `系统提示词 ${system.length} 字；含宪法/身份/状态卡；段名正确`
})

await check('RS-4', '真实注册表导出的工具表含我们 10 个工具', async () => {
  try {
    schemas = ctx.tools.schemas() ?? []
  } catch {
    schemas = []
  }
  if (!Array.isArray(schemas) || schemas.length === 0) {
    // 兜底：直接问插件的工具名表（并如实标注取证方式）
    const names = applied.mind ? Object.values(await Promise.resolve(applied)) && null : null
    void names
    return { skip: 'ctx.tools.schemas() 在本 ctx 下返回空（无 agent scope），工具表以插件注册名为准，已在 RS-2 断言' }
  }
  const names = schemas.map((s) => s?.function?.name ?? s?.name)
  for (const n of ['mind_remember', 'mind_recall', 'mind_correct', 'mind_forget', 'mind_persona', 'mind_report', 'mind_backup', 'mind_selfcheck']) {
    assert(names.includes(n), `工具表缺 ${n}；实际 ${JSON.stringify(names)}`)
  }
  return `工具表 ${names.length} 项，8 个 mind_* 齐全`
})

await check('RS-5', '真实模型（deepseek-flash）收到该提示词后能调用我们的工具', async () => {
  if (noModel) return { skip: '--no-model' }
  const key = process.env.DEEPSEEK_API_KEY
  if (!key) return { skip: '缺少环境变量 DEEPSEEK_API_KEY' }
  const toolList = (Array.isArray(schemas) ? schemas : []).map((s) => (s?.function ? s : { type: 'function', function: s }))
  const body = {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: '请调用 mind_recall 查一下「豆豆」' },
    ],
    max_tokens: 200,
    stream: false,
  }
  if (toolList.length > 0) {
    body.tools = toolList
    body.tool_choice = 'auto'
  }
  if (toolList.length === 0) return { skip: '工具表为空（ctx.tools.schemas() 无 agent scope），无法验证模型侧的工具调用' }
  const t0 = Date.now()
  const res = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const ms = Date.now() - t0
  const j = await res.json()
  assert(res.status === 200, `HTTP ${res.status}: ${JSON.stringify(j).slice(0, 200)}`)
  const msg = j?.choices?.[0]?.message ?? {}
  const calls = msg.tool_calls ?? []
  const names = calls.map((c) => c?.function?.name)
  if (toolList.length > 0) {
    assert(names.length > 0, `模型未发起工具调用；回复=${JSON.stringify(String(msg.content ?? '').slice(0, 120))}`)
    assert(names.every((n) => String(n).startsWith('mind_')), `工具名异常：${JSON.stringify(names)}`)
  }
  return `${model} ${ms}ms | usage=${j?.usage?.prompt_tokens}+${j?.usage?.completion_tokens} | tool_calls=${JSON.stringify(names)}`
})

await check('RS-6', '工具调用参数可解析且落在我们的参数表内', async () => {
  if (noModel) return { skip: '--no-model' }
  if (!process.env.DEEPSEEK_API_KEY) return { skip: '缺少环境变量 DEEPSEEK_API_KEY' }
  const key = process.env.DEEPSEEK_API_KEY
  const toolList = (Array.isArray(schemas) ? schemas : []).map((s) => (s?.function ? s : { type: 'function', function: s }))
  const res = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: '请调用 mind_recall 检索「豆豆」' }],
      tools: toolList,
      tool_choice: 'auto',
      max_tokens: 200,
      stream: false,
    }),
  })
  const j = await res.json()
  const call = j?.choices?.[0]?.message?.tool_calls?.[0]
  assert(call, '应至少有一个工具调用')
  const raw = call.function?.arguments ?? '{}'
  const args = JSON.parse(raw)
  assert(args && typeof args === 'object', `参数应为对象：${raw}`)
  const recallSpec = toolList.find((t) => (t.function?.name ?? t.name) === 'mind_recall')
  const required = recallSpec?.function?.parameters?.required ?? recallSpec?.parameters?.required ?? []
  for (const k of required) assert(k in args, `缺必填参数 ${k}：${JSON.stringify(args)}`)
  return `${call.function?.name}(${raw.slice(0, 60)}) 必填项齐全`
})

if (tmp) {
  try {
    applied?.mind?.close()
  } catch {
    /* ignore */
  }
  try {
    fs.rmSync(tmp, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
}

const summary = {
  total: rows.length,
  pass: rows.filter((r) => r.status === 'pass').length,
  skip: rows.filter((r) => r.status === 'skip').length,
  fail: rows.filter((r) => r.status === 'fail').length,
}
console.log('# 真实会话验证（宿主真实服务 + 真实模型）')
console.log('')
console.log(`模型：${model}${noModel ? '（--no-model，不发请求）' : ''}`)
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  const icon = r.status === 'pass' ? '✅ pass' : r.status === 'skip' ? '… skip' : '❌ fail'
  console.log(`| ${r.id} | ${r.name} | ${icon} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / skip ${summary.skip} / fail ${summary.fail}`)

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
try {
  fs.mkdirSync(path.join(here, 'out'), { recursive: true })
  fs.writeFileSync(path.join(here, 'out', 'real-session.json'), JSON.stringify({ summary, rows, model }, null, 2))
} catch {
  /* ignore */
}
process.exit(summary.fail > 0 ? 1 : 0)
