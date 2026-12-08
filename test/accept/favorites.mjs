#!/usr/bin/env node
/** v70 收藏：无理由空间。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { addFavorite, listFavorites, removeFavorite } from '../../lib/self/favorites.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fav-'))
const db = new DatabaseSync(path.join(root, 'db.sqlite'))
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const a = addFavorite(db, { kind: 'video', title: '看了三遍的 MV', note: '就是喜欢', nowMs: Date.now() })
  assert(a.ok, JSON.stringify(a))
  assert(listFavorites(db).length === 1, 'list')
  assert(removeFavorite(db, a.id).ok, 'remove')
  assert(listFavorites(db).length === 0, 'empty')
  pass += 1; console.log('- ✅ FAV-1 无理由收藏')
} catch (e) { fail += 1; console.log('- ❌ FAV-1：' + e.message) } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
