#!/usr/bin/env node
/**
 * 提示词注入的端到端验证（D-018 收口）：用**宿主真实的 cordis Context + SystemPrompt + renderPrompt**
 * 验证我们的前缀/尾部真的进入了最终系统提示词，且顺序正确、不与他人冲突。
 *
 * 用法：node test/accept/prompt-inject.mjs [--dsh <node_modules/@deepseek-ai 路径>]
 * 退出码：0 全过；1 有失败。
 *
 * 与 host-mount.mjs 的区别：
 * - host-mount 验的是「工具规格能被真实 defineTool 接受」（工具面）；
 * - 本文件验的是「人格段能被真实提示词服务接受并渲染进最终提示词」（提示词面）。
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
const imp = (rel) => import(pathToFileURL(path.join(dshRoot, rel)).href)

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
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

let Context
let SystemPrompt
let renderPrompt
let plugin
let ctx
let applied
let tmp

await check('PI-1', '导入宿主真实的 Context / SystemPrompt / renderPrompt', async () => {
  ;({ Context } = await imp('cordis/lib/index.js'))
  ;({ SystemPrompt, renderPrompt } = await imp('dsh-system-prompt/lib/index.js'))
  assert(typeof Context === 'function', 'cordis.Context 未导出')
  assert(typeof SystemPrompt === 'function', 'SystemPrompt 未导出')
  assert(typeof renderPrompt === 'function', 'renderPrompt 未导出')
  return '三个真实实现均可用'
})

await check('PI-2', '真实服务构造 + 槽位 order 与实现一致', async () => {
  ctx = new Context()
  const sp = new SystemPrompt(ctx, { includeHarnessIdentity: false, personaPrefix: '', personaSuffix: '' })
  // 注意：cordis 的 ctx.systemPrompt 是服务访问代理（同原型、同底层状态），不是构造出来的那个对象本身
  const viaCtx = ctx.systemPrompt
  assert(viaCtx && viaCtx.constructor && viaCtx.constructor.name === 'SystemPrompt', 'ctx.systemPrompt 应是 SystemPrompt 服务')
  eq(typeof viaCtx.section, 'function', '服务应暴露 section()')
  eq(sp.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'), 0, '前缀槽位')
  eq(sp.getSectionOrder('DEPLOYMENT_PERSONA_SUFFIX'), 10200, '尾部槽位')
  eq(viaCtx.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'), 0, '经 ctx 访问的 order 应一致')
  return `ctx.systemPrompt 为 SystemPrompt 服务代理；PREFIX=0 / SUFFIX=10200（sp 与 ctx 两条路径一致）`
})

await check('PI-3', 'apply() 用真实服务注册了两个段', async () => {
  plugin = await import('../../lib/index.js')
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-'))
  // 本套件验的是 Host 级单一记忆模式（卡模式默认开启后 Host 级不再注册）
  applied = await plugin.apply(ctx, {
    dataDir: path.join(tmp, 'data'),
    keystore: path.join(tmp, 'keys'),
    identity: { name: '豆豆', form: '你' },
    cards: { enabled: false },
  })
  eq(applied.mounted.sections, 2, '应注册 2 个段')
  eq(applied.mounted.promptService, true, '应识别到真实提示词服务')
  return `tools=${applied.mounted.tools}（本 ctx 无 tools 服务，故 0）；sections=2`
})

await check('PI-4', '渲染后的系统提示词包含我们的前缀', async () => {
  const assembly = await ctx.systemPrompt.assemble({})
  const text = renderPrompt(assembly)
  assert(typeof text === 'string' && text.length > 0, '渲染结果为空')
  assert(text.includes('你是「她」'), `应包含宪法首句，实际前 200 字：${text.slice(0, 200)}`)
  assert(text.includes('豆豆'), '应包含身份锚里的名字')
  const names = (assembly.sections ?? []).map((s) => s.name)
  assert(names.includes(plugin.SECTIONS.prefix), `装配应含 ${plugin.SECTIONS.prefix}，实际 ${JSON.stringify(names)}`)
  // 宿主自己会注册 `deployment:persona-prefix`（空文本）；我们用的是独立段名，不是去占用它
  assert(plugin.SECTIONS.prefix !== 'deployment:persona-prefix', '我们的段名不得与宿主槽位同名')
  assert(plugin.SECTIONS.tail !== 'deployment:persona-suffix', '我们的段名不得与宿主槽位同名')
  const ourOnes = names.filter((n) => n.startsWith('mind:'))
  eq(ourOnes.length, 2, `应有 2 个 mind:* 段，实际 ${JSON.stringify(ourOnes)}`)
  return `提示词 ${text.length} 字；段名含 ${plugin.SECTIONS.prefix}（独立名，不占用 deployment:*）`
})

await check('PI-5', '前缀排在更高 order 的段之前（顺序正确）', async () => {
  // 插一个 order=1000 的段做对照
  ctx.systemPrompt.section({ name: 'test:later', order: 1000, text: '【对照段】应排在前缀之后' })
  const assembly = await ctx.systemPrompt.assemble({})
  const text = renderPrompt(assembly)
  const iPrefix = text.indexOf('你是「她」')
  const iLater = text.indexOf('【对照段】')
  assert(iPrefix >= 0 && iLater >= 0, '两段都应出现')
  assert(iPrefix < iLater, `前缀应在前面对照段之前（${iPrefix} vs ${iLater}）`)
  return `前缀位置 ${iPrefix} < 对照段位置 ${iLater}`
})

await check('PI-6', '尾部可动态刷新且不重复堆积', async () => {
  const mind = applied.mind
  assert(typeof mind.refreshTail === 'function', '应提供 refreshTail')
  mind.refreshTail({ identity: { name: '豆豆' } })
  const a1 = renderPrompt(await ctx.systemPrompt.assemble({}))
  const tailName = plugin.SECTIONS.tail
  const countOf = (text, needle) => text.split(needle).length - 1
  const occurrences1 = countOf(a1, '【阶段】')
  assert(occurrences1 <= 1, `尾部不得重复堆积，实际出现 ${occurrences1} 次`)
  mind.refreshTail({ identity: { name: '豆豆' } })
  const a2 = renderPrompt(await ctx.systemPrompt.assemble({}))
  const occurrences2 = countOf(a2, '【阶段】')
  eq(occurrences2, occurrences1, '再次刷新不应增加出现次数')
  const names = (await ctx.systemPrompt.assemble({})).sections.map((s) => s.name)
  eq(names.filter((n) => n === tailName).length, 1, `同名段只应存在一个，实际 ${names.filter((n) => n === tailName).length}`)
  return `尾部出现 ${occurrences2} 次；同名段唯一`
})

await check('PI-9', '尾部按当前用户消息召回，且前缀稳定', async () => {
  const mind = applied.mind
  mind.memory.remember({ text: '她喜欢在放学后绕远路回家，说那样能多看一眼樱花', gist: '绕远路看樱花', salience: 0.9, sensitivity: 'normal' })
  const before = renderPrompt(await ctx.systemPrompt.assemble({}))
  assert(!before.includes('绕远路'), '没有 query 时尾部不应注入记忆')
  mind.observeUserQuery('樱花')
  const after = renderPrompt(await ctx.systemPrompt.assemble({}))
  assert(after.includes('【你记得的事】'), `尾部应出现记忆段：${after.slice(-400)}`)
  assert(after.includes('绕远路'), '尾部应含按 query 召回的原文')
  // 前缀稳定：两次装配的前缀文本一致
  const asm1 = await ctx.systemPrompt.assemble({})
  const asm2 = await ctx.systemPrompt.assemble({})
  const pref1 = asm1.sections.find((s) => s.name === plugin.SECTIONS.prefix)?.text ?? ''
  const pref2 = asm2.sections.find((s) => s.name === plugin.SECTIONS.prefix)?.text ?? ''
  eq(pref1, pref2, '前缀应稳定（同一输入逐字节一致）')
  const tail1 = asm1.sections.find((s) => s.name === plugin.SECTIONS.tail)?.text ?? ''
  const tail2 = asm2.sections.find((s) => s.name === plugin.SECTIONS.tail)?.text ?? ''
  eq(tail1, tail2, '尾部对同一 query 应稳定')
  return `尾部含记忆（${[...tail1].length} 字），前缀 ${[...pref1].length} 字且稳定`
})

await check('PI-10', '注入总量在 §6.5 预算内', async () => {
  const asm = await ctx.systemPrompt.assemble({})
  const ours = asm.sections.filter((s) => String(s.name).startsWith('mind:'))
  const total = ours.reduce((n, s) => n + [...String(s.text ?? '')].length, 0)
  const { BUDGET } = await import('../../lib/constants.js')
  assert(total > 0, '应有注入内容')
  assert(total <= BUDGET.contentTotal, `注入 ${total} 字超出内容预算 ${BUDGET.contentTotal}`)
  return `两个段合计 ${total} / ${BUDGET.contentTotal} 字符`
})

await check('PI-7', 'mind.close() 不抛错（段撤销由 ctx.effect 管理，此处不断言）', async () => {
  const assembly = await ctx.systemPrompt.assemble({})
  const before = assembly.sections.length
  applied.mind.close()
  assert(before > 0, '装配应有段')
  return `dispose 前 ${before} 段；mind.close() 未抛错（段落 disposer 交给 ctx.effect，未在本用例中断言）`
})

await check('PI-8', '设置页 schema：用真实 schemastery 构建，且不含行为旋钮', async () => {
  const { default: z } = await imp('schemastery/lib/index.mjs')
  const { buildConfig, FORBIDDEN_KNOBS } = await import('../../lib/config-schema.js')
  const schema = buildConfig(z)
  assert(schema && typeof schema.toJSON === 'function', 'buildConfig 应返回 schemastery schema')
  const json = schema.toJSON()
  const text = JSON.stringify(json)
  for (const field of ['dataDir', 'keystore', 'tz', 'l2', 'presence']) {
    assert(text.includes(`"${field}"`), `schema 应包含 ${field}，实际 ${text.slice(0, 200)}`)
  }
  const leaked = FORBIDDEN_KNOBS.filter((k) => text.includes(`"${k}"`))
  eq(leaked.length, 0, `不得把行为参数暴露成设置项：${leaked.join(',')}`)
  return `真实 schemastery 构建成功；字段=dataDir/keystore/tz/l2/presence；无行为旋钮`
})

if (tmp) {
  try {
    fs.rmSync(tmp, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
}

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 提示词注入端到端验证（宿主真实实现）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)

const outFile = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'out', 'prompt-inject.json')
try {
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, JSON.stringify({ summary, rows }, null, 2))
} catch {
  /* ignore */
}
process.exit(summary.fail > 0 ? 1 : 0)
