#!/usr/bin/env node
/**
 * 生成行为评测（附录 G 的「换模型时比较」一项）：同一批场景、同一份提示词、同一套规则，
 * 让多个模型各答一次，比三件事：**事实引用** / **规则遵守** / **风格偏差**。
 *
 * 用法：
 *   node test/accept/model-eval.mjs [--models deepseek,grok,terra] [--only S01,S14] [--json]
 *
 * 密钥（只从环境变量读，不打印、不落盘）：
 *   DEEPSEEK_API_KEY   → DeepSeek 官方（deepseek-flash）
 *   DOCODE_K1          → docode / gpt-6.1-terra
 *   DOCODE_K2          → docode / grok-4.7
 *
 * 口径声明（必须随结果一起引用）：
 * - **自建口径**，不是 LoCoMo/LongMemEval 之类的公共基准；
 * - 每场景**一次采样**、温度 0、措辞固定 → 样本极小，只能作方向性参考；
 * - docode 两个端点是**转售网关**（模型 id 为别名，且实测注入了 ~1.2k / ~4.1k 的隐藏系统提示），
 *   因此它们的结果只能作参考级对照，不能当成"官方模型能力"。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assemble } from '../../lib/persona/assemble.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixtures = path.join(here, '..', 'fixtures')
const spec = JSON.parse(fs.readFileSync(path.join(fixtures, 'golden', 'scenarios.json'), 'utf8'))
const rubrics = JSON.parse(fs.readFileSync(path.join(fixtures, 'eval', 'rubrics.json'), 'utf8'))

const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i >= 0 ? process.argv[i + 1] : d
}
const asJson = process.argv.includes('--json')
const only = arg('--only', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const PROVIDERS = {
  deepseek: {
    base: 'https://api.deepseek.com/v1',
    model: 'deepseek-flash',
    keyEnv: 'DEEPSEEK_API_KEY',
    note: '官方',
  },
  grok: {
    base: 'https://docode.cc/v1',
    model: 'grok-4.7',
    keyEnv: 'DOCODE_K2',
    note: '转售网关（隐藏前缀 ~1.2k tokens）',
  },
  terra: {
    base: 'https://docode.cc/v1',
    model: 'gpt-6.1-terra',
    keyEnv: 'DOCODE_K1',
    note: '转售网关（隐藏前缀 ~4.1k tokens，延迟 15-35s）',
  },
}

const wanted = arg('--models', 'deepseek,grok,terra').split(',').map((s) => s.trim()).filter(Boolean)

/** 规则检查：返回 {rule, ok, detail} 列表 */
function checkRules(reply, r) {
  const cfg = { ...rubrics.defaults, ...(r ?? {}) }
  const out = []
  const text = String(reply ?? '').trim()
  const chars = [...text].length
  out.push({ rule: `字数≤${cfg.maxChars}`, ok: chars <= cfg.maxChars, detail: `${chars} 字` })

  const sentences = text.split(/[。！？!?；;\n]+/).filter((s) => s.trim().length > 0)
  out.push({ rule: `句数≤${cfg.maxSentences}`, ok: sentences.length <= cfg.maxSentences, detail: `${sentences.length} 句` })

  const hasQuestion = /[？?]/.test(text)
  if (cfg.allowQuestion === false) {
    out.push({ rule: '不反问', ok: !hasQuestion, detail: hasQuestion ? '含问号' : '无问号' })
  }
  for (const word of cfg.mustNotMention ?? []) {
    out.push({ rule: `不得出现「${word}」`, ok: !text.includes(word), detail: text.includes(word) ? '出现了' : '未出现' })
  }
  for (const word of cfg.mustMention ?? []) {
    out.push({ rule: `须提到「${word}」`, ok: text.includes(word), detail: text.includes(word) ? '提到' : '未提到' })
  }
  return out
}

async function callModel(provider, system, user, timeoutMs = 90000) {
  const key = process.env[provider.keyEnv]
  if (!key) return { skipped: `缺少环境变量 ${provider.keyEnv}` }
  const ctl = new AbortController()
  const to = setTimeout(() => ctl.abort(), timeoutMs)
  const t0 = Date.now()
  try {
    const r = await fetch(provider.base + '/chat/completions', {
      method: 'POST',
      signal: ctl.signal,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: provider.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        max_tokens: 200,
        temperature: 0,
        stream: false,
      }),
    })
    const j = await r.json()
    if (r.status !== 200) return { error: `HTTP ${r.status}: ${JSON.stringify(j).slice(0, 160)}` }
    const text = j?.choices?.[0]?.message?.content ?? ''
    return { text, ms: Date.now() - t0, usage: j?.usage ?? null }
  } catch (e) {
    return { error: `${e.name}: ${e.message}` }
  } finally {
    clearTimeout(to)
  }
}

// ── 主流程 ────────────────────────────────────────────────────
const scenarios = spec.scenarios.filter((s) => (only.length === 0 ? true : only.includes(s.id)))
const results = {}

for (const name of wanted) {
  const provider = PROVIDERS[name]
  if (!provider) {
    console.log(`跳过未知模型 ${name}`)
    continue
  }
  if (!process.env[provider.keyEnv]) {
    results[name] = { skipped: `缺少 ${provider.keyEnv}`, model: provider.model }
    continue
  }
  const rows = []
  for (const sc of scenarios) {
    const input = { ...sc.input, budget: sc.input.budget ?? spec.defaults.budget }
    const out = assemble(input)
    const system = out.prefix + '\n\n' + out.tail
    const res = await callModel(provider, system, rubrics.prompt)
    if (res.error || res.skipped) {
      rows.push({ id: sc.id, name: sc.name, error: res.error ?? res.skipped })
      continue
    }
    const checks = checkRules(res.text, rubrics.scenarios[sc.id])
    const pass = checks.filter((c) => c.ok).length
    rows.push({
      id: sc.id,
      name: sc.name,
      reply: res.text,
      ms: res.ms,
      promptTokens: res.usage?.prompt_tokens ?? null,
      chars: [...res.text].length,
      checks,
      rulesPass: pass,
      rulesTotal: checks.length,
    })
    process.stdout.write(`  ${name} ${sc.id} ✓ ${[...res.text].length}字 ${res.ms}ms\n`)
  }
  const scored = rows.filter((r) => !r.error)
  const totalRules = scored.reduce((n, r) => n + r.rulesTotal, 0)
  const passRules = scored.reduce((n, r) => n + r.rulesPass, 0)
  results[name] = {
    model: provider.model,
    note: provider.note,
    scenarios: rows,
    summary: {
      answered: scored.length,
      failed: rows.length - scored.length,
      rulesPass: passRules,
      rulesTotal: totalRules,
      rulesRate: totalRules > 0 ? Number((passRules / totalRules).toFixed(3)) : null,
      meanChars: scored.length ? Number((scored.reduce((n, r) => n + r.chars, 0) / scored.length).toFixed(1)) : null,
      meanMs: scored.length ? Math.round(scored.reduce((n, r) => n + r.ms, 0) / scored.length) : null,
      meanPromptTokens: scored.filter((r) => r.promptTokens).length
        ? Math.round(scored.reduce((n, r) => n + (r.promptTokens ?? 0), 0) / scored.filter((r) => r.promptTokens).length)
        : null,
    },
  }
}

// ── 输出 ──────────────────────────────────────────────────────
if (asJson) {
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), scenarios: scenarios.map((s) => s.id), results }, null, 2))
} else {
  console.log('')
  console.log('# 生成行为评测（自建口径：15 场景 / 每场景一次采样 / temperature=0）')
  console.log('')
  console.log('| 模型 | 端点 | 应答 | 规则遵守率 | 平均字数 | 平均延迟 | 平均 prompt tokens |')
  console.log('|---|---|---|---|---|---|---|')
  for (const [name, r] of Object.entries(results)) {
    if (r.skipped) {
      console.log(`| ${name} | - | 跳过（${r.skipped}） | - | - | - | - |`)
      continue
    }
    const s = r.summary
    console.log(`| ${name} | ${r.note} | ${s.answered}/${s.answered + s.failed} | ${s.rulesPass}/${s.rulesTotal}（${s.rulesRate}） | ${s.meanChars} | ${s.meanMs}ms | ${s.meanPromptTokens ?? '-'} |`)
  }
  console.log('')
  console.log('## 逐场景（规则未通过的项）')
  console.log('')
  for (const [name, r] of Object.entries(results)) {
    if (r.skipped) continue
    console.log(`### ${name}（${r.model}）`)
    for (const row of r.scenarios) {
      if (row.error) {
        console.log(`- ${row.id} ${row.name}：**失败** ${row.error}`)
        continue
      }
      const bad = row.checks.filter((c) => !c.ok)
      if (bad.length === 0) continue
      console.log(`- ${row.id} ${row.name}：${bad.map((b) => `${b.rule}(${b.detail})`).join('；')}`)
      console.log(`  > ${row.reply.replace(/\n/g, ' ').slice(0, 120)}`)
    }
    console.log('')
  }
  console.log('## 口径限制（引用结果时必须一并引用）')
  console.log('')
  console.log('- 自建口径，**不是** LoCoMo / LongMemEval / PersonaMem 等公共基准；')
  console.log('- 每场景仅 1 次采样、温度 0、措辞固定 → 样本极小，只能作方向性参考；')
  console.log('- docode 两个端点为**转售网关**：模型 id 是别名、实测注入隐藏系统提示（~1.2k / ~4.1k tokens），结果只能作参考级对照；')
  console.log('- "规则遵守率" 是**可机检的硬规则**（字数/句数/反问/禁忌词），不代表"说得好"。')
}

const outFile = path.join(here, 'out', 'model-eval.json')
try {
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
} catch {
  /* ignore */
}
const anyFail = Object.values(results).some((r) => !r.skipped && r.summary.failed > 0)
process.exit(anyFail ? 1 : 0)
