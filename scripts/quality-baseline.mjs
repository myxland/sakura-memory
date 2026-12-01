#!/usr/bin/env node
/**
 * P1 七项质量基线：采集/校验框架。
 *
 * 本脚本不生成假数据：没有真实数据集、样本量、置信区间、原始产物、独立复核，
 * 就保持 blocked。只有全部字段齐备才写 baseline.json 并退出 0。
 *
 * 用法：
 *   node scripts/quality-baseline.mjs --init
 *   node scripts/quality-baseline.mjs --file path/to/baseline.json
 *   node scripts/quality-baseline.mjs --file ... --out test-report/quality-baseline.json
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const argv = process.argv.slice(2)
const has = (x) => argv.includes(x)
const valueOf = (x) => (has(x) ? argv[argv.indexOf(x) + 1] : undefined)

export const METRICS = Object.freeze([
  'evidence-recall@5',
  'lifecycle-filter-loss@5',
  'fabrication_rate',
  'cross_session_consistency',
  'decay_robustness',
  'compaction_recall',
  'self_flip_rate',
])

export const REQUIRED = Object.freeze(['dataset', 'sampleSize', 'ci', 'rawArtifact', 'reviewer', 'collectedAt'])

export function template() {
  return {
    version: 1,
    metrics: Object.fromEntries(METRICS.map((id) => [id, {
      dataset: '',
      sampleSize: 0,
      ci: null,
      rawArtifact: '',
      reviewer: '',
      collectedAt: '',
      value: null,
    }])),
  }
}

export function validateBaseline(obj) {
  const errors = []
  if (!obj || typeof obj !== 'object' || !obj.metrics) return { ok: false, errors: ['missing_metrics'] }
  for (const id of METRICS) {
    const m = obj.metrics[id]
    if (!m) { errors.push(`${id}:missing`); continue }
    for (const key of REQUIRED) {
      const v = m[key]
      if (key === 'sampleSize' ? !(Number.isFinite(Number(v)) && Number(v) > 0) : key === 'ci' ? !(Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(Number(x)))) : !String(v ?? '').trim()) {
        errors.push(`${id}:${key}`)
      }
    }
  }
  return { ok: errors.length === 0, errors }
}

const out = valueOf('--out') ?? path.join(repo, 'test-report', 'quality-baseline.json')
const file = valueOf('--file')

if (has('--init')) {
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(template(), null, 2))
  console.log(`wrote template: ${out}`)
  console.log('fill real dataset/sampleSize/ci/rawArtifact/reviewer before claiming a baseline')
  process.exit(0)
}

if (!file) {
  console.log('# P1 质量基线')
  console.log('blocked:no-baseline：没有真实数据集/样本量/置信区间/原始产物/独立复核')
  console.log('usage: node scripts/quality-baseline.mjs --init')
  process.exit(1)
}

let parsed
try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) {
  console.log('blocked:bad_json ' + String(error.message ?? error))
  process.exit(1)
}
const v = validateBaseline(parsed)
if (!v.ok) {
  console.log('blocked:incomplete')
  for (const e of v.errors) console.log('- ' + e)
  process.exit(1)
}
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify({ ...parsed, validatedAt: new Date().toISOString() }, null, 2))
console.log(`baseline validated: ${out}`)
