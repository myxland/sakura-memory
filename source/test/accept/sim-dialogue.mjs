#!/usr/bin/env node
/**
 * S1 对话模拟（确定性，不调模型）：
 * 每轮用户说一句 → 写入记忆 → 抽查召回/注入。
 * 用法：node ... --profile smoke|standard|deep
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const profile = (() => {
  const i = process.argv.indexOf('--profile')
  return i >= 0 ? String(process.argv[i + 1] ?? 'standard') : 'standard'
})()
const turnsArg = (() => { const i = process.argv.indexOf('--turns'); return i >= 0 ? Number(process.argv[i + 1]) : 0 })()
const TURNS = turnsArg > 0 ? Math.min(3000, Math.floor(turnsArg)) : ({ smoke: 30, standard: 120, deep: 300 }[profile] ?? 120)
const T0 = Date.parse('2026-11-20T10:00:00+08:00')

const TOPICS = [
  { key: '书店', text: '我周末常去河边那家旧书店' },
  { key: '猫', text: '我家猫叫豆豆，是三花' },
  { key: '咖啡', text: '我只喝美式，不加糖' },
  { key: '跑步', text: '最近在练五公里，膝盖有点疼' },
  { key: '生日', text: '我的生日在三月十七' },
  { key: '朋友', text: '阿蓝是我认识十年的朋友' },
  { key: '工作', text: '最近在赶一个上线项目，常加班' },
  { key: '电影', text: '我喜欢看老港片，尤其是王家卫' },
  { key: '旅行', text: '想去一次北海道看雪' },
  { key: '边界', text: '别在晚上十一点后给我发提醒' },
]

function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `sim-${profile}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, cleanup() { try { mind.close?.() } catch {}; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check(`SIM-1-${profile}`, `${TURNS} 轮：记忆写入、召回、注入`, async () => {
  const e = env()
  const ids = []
  for (let i = 0; i < TURNS; i += 1) {
    const t = TOPICS[i % TOPICS.length]
    const text = `${t.text}（第 ${i + 1} 轮）`
    const r = e.mind.memory.remember({ text, gist: `${t.key}${i + 1}`, title: t.key, salience: 0.7, sensitivity: 'normal', nowMs: T0 + i * 60000 })
    assert(r.ok, `第 ${i + 1} 轮写入失败：${JSON.stringify(r).slice(0, 160)}`)
    ids.push(r.data?.id)
  }
  eq(ids.filter(Boolean).length, TURNS, '每轮都应有记忆 id')
  // 抽查最后 10 轮：召回与注入都应命中最近内容
  for (let i = Math.max(0, TURNS - 10); i < TURNS; i += 1) {
    const t = TOPICS[i % TOPICS.length]
    const query = `${t.key}${i + 1}`
    const rec = e.mind.memory.recall({ query, k: 5 })
    assert(rec.ok && (rec.data.hits ?? []).some((h) => String(h.gist ?? '').includes(query)), `召回未命中 ${query}`)
  }
  const last = TOPICS[(TURNS - 1) % TOPICS.length]
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: `${last.key}${TURNS}` })
  assert(String(inj.tail ?? '').length > 0 || String(inj.state ?? '').length > 0, '注入为空')
  e.cleanup()
  return `${TURNS} 轮`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log(`# 对话模拟（S1 / ${profile}）`)
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
