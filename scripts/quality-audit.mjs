#!/usr/bin/env node
/**
 * 质量基线审计（不发模型）：统计现有学习候选的文档腔/低质/重复。
 * 用法：node scripts/quality-audit.mjs [cardId]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { screenCandidate } from '../lib/learn/guard.js'

const cardsRoot = path.join(os.homedir(), '.dsh-mind', 'cards')
const only = process.argv[2] ?? ''
const report = []

for (const name of fs.readdirSync(cardsRoot)) {
  if (only && name !== only) continue
  const dbPath = path.join(cardsRoot, name, 'data', 'mind.db')
  if (!fs.existsSync(dbPath)) continue
  let db
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const articles = db.prepare('SELECT COUNT(*) c FROM learn_articles').get().c
    if (!articles) continue
    const rows = db.prepare('SELECT id, article_id, kind, topic, pattern, example, status FROM learn_candidates').all()
    const byReason = new Map()
    const bad = []
    const topics = new Map()
    for (const x of rows) {
      const r = screenCandidate(x)
      if (!r.ok) { byReason.set(r.reason, (byReason.get(r.reason) ?? 0) + 1); bad.push({ id: x.id, kind: x.kind, name: x.topic ?? x.pattern, reason: r.reason }) }
      const key = x.topic ?? x.pattern
      if (key) topics.set(key, (topics.get(key) ?? 0) + 1)
    }
    const dup = [...topics.entries()].filter(([, n]) => n > 1)
    report.push({ card: name, articles, candidates: rows.length, bad: bad.length, byReason: Object.fromEntries(byReason), duplicates: dup, examples: bad.slice(0, 8) })
  } catch { /* ignore */ } finally { try { db?.close() } catch { /* ignore */ } }
}

const total = report.reduce((n, r) => n + r.candidates, 0)
const bad = report.reduce((n, r) => n + r.bad, 0)
console.log('# 学习候选质量基线')
for (const r of report) {
  console.log(`\n## ${r.card}`)
  console.log(`- 素材：${r.articles}`)
  console.log(`- 候选：${r.candidates}`)
  console.log(`- 低质：${r.bad}${r.candidates ? '（' + Math.round((r.bad / r.candidates) * 100) + '%）' : ''}`)
  console.log(`- 原因：${JSON.stringify(r.byReason)}`)
  console.log(`- 重复主题：${r.duplicates.length ? JSON.stringify(r.duplicates) : '无'}`)
  if (r.examples.length) console.log(`- 例子：${r.examples.map((x) => `${x.name}(${x.reason})`).join('、')}`)
}
console.log(`\n合计：候选 ${total}，低质 ${bad}${total ? '（' + Math.round((bad / total) * 100) + '%）' : ''}`)
