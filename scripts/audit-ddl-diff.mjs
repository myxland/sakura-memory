#!/usr/bin/env node
/**
 * P0-2 DDL 差异：设计 E.2 的 43 张逻辑表 vs 当前运行时表。
 * 只列差异，不判断“缺功能”；同名/改名/新模块需人工归类。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../lib/api.js'

const DESIGN = [
  'memories', 'memory_sources', 'memory_relations', 'memory_revisions', 'memory_conflicts', 'memory_conflict_items', 'facts',
  'memory_fts', 'memory_fts_tri', 'memory_gram',
  'access_log', 'context_snapshots', 'context_snapshot_items',
  'intentions',
  'audit_logs', 'deletion_jobs', 'approval_requests',
  'quarantine',
  'constitution', 'persona_versions', 'traits', 'trait_history', 'locks', 'state_kv', 'affect_events', 'persons', 'relationship_events', 'habits', 'habit_events', 'self_claims', 'goals', 'milestones',
  'beliefs', 'belief_evidence', 'plans', 'plan_steps', 'decisions',
  'learning_candidates', 'skills', 'skill_versions',
  'parameter_definitions', 'parameter_versions',
  'evaluation_runs',
]

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ddl-diff-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
try {
  const all = mind.db.prepare("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
  const actual = all.filter((x) => !/^memory_fts_/.test(x.name)).map((x) => x.name)
  const extra = actual.filter((x) => !DESIGN.includes(x))
  const missing = DESIGN.filter((x) => !actual.includes(x))
  console.log(JSON.stringify({
    designCount: DESIGN.length,
    actualCount: actual.length,
    shadowCount: all.length - actual.length,
    missingCount: missing.length,
    extraCount: extra.length,
    missing,
    extra,
  }, null, 2))
} finally {
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
}
