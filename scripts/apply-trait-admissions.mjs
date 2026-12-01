#!/usr/bin/env node
/**
 * A3：把八项准入元数据应用到已有卡。
 * 用法：
 *   node scripts/apply-trait-admissions.mjs manifest.json [--cards-root DIR] [--dry-run]
 *
 * manifest:
 * {
 *   "cards": {
 *     "card_x": {
 *       "warmth": { "behavior": "...", "observation": "...", "unit": "...",
 *         "humanBaseline": {"value":50,"ci":[45,55]},
 *         "modelBaseline": {"value":52,"ci":[48,56]},
 *         "mapping":"...", "driftBudget":{"single":3,"monthly":10},
 *         "rules":[{"name":"r1","when":"...","input":"...","logic":"...","output":"...","conflict":"...","test":"..."},
 *                  {"name":"r2",...},{"name":"r3",...}]
 *       }
 *     }
 *   }
 * }
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openAndMigrate } from '../lib/db/db.js'
import { initTraits, setTraitAdmission, validateAdmission } from '../lib/persona/traits.js'

const argv = process.argv.slice(2)
const manifestPath = argv.find((x) => !x.startsWith('--') && x.endsWith('.json'))
if (!manifestPath) { console.error('usage: node scripts/apply-trait-admissions.mjs manifest.json [--cards-root DIR] [--dry-run]'); process.exit(2) }
const rootIdx = argv.indexOf('--cards-root')
const cardsRoot = rootIdx >= 0 ? argv[rootIdx + 1] : path.join(os.homedir(), '.dsh-mind', 'cards')
const dryRun = argv.includes('--dry-run')

let manifest
try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) } catch (e) { console.error('bad manifest:', e.message); process.exit(2) }
const cards = manifest?.cards ?? {}
let applied = 0
let skipped = 0
for (const [cardId, dims] of Object.entries(cards)) {
  const dbFile = path.join(cardsRoot, cardId, 'data', 'mind.db')
  if (!fs.existsSync(dbFile)) { console.log(`skip ${cardId}: no db`); skipped += 1; continue }
  if (dryRun) { console.log(`would apply ${cardId}: ${Object.keys(dims).join(',')}`); continue }
  const db = openAndMigrate({ file: dbFile, dataDir: path.dirname(path.dirname(dbFile)) })
  try {
    initTraits(db)
    for (const [dim, admission] of Object.entries(dims)) {
      const v = validateAdmission(admission)
      if (!v.ok) { console.log(`skip ${cardId}/${dim}: ${v.missing.join(',')}`); skipped += 1; continue }
      const r = setTraitAdmission(db, dim, admission)
      if (r.ok) applied += 1; else { console.log(`fail ${cardId}/${dim}: ${r.reason}`); skipped += 1 }
    }
  } finally { try { db.close() } catch { /* ignore */ } }
}
console.log(`applied ${applied}, skipped ${skipped}${dryRun ? ' (dry-run)' : ''}`)
