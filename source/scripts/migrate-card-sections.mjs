// CLI 脚本
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createCardLibrary } from "../lib/cards/library.js"
import { migrateCardSections } from "../lib/cards/markdown.js"
const root = path.join(os.homedir(), ".dsh-mind")
const apply = process.argv.includes("--apply")
const lib = createCardLibrary({ root })
let changed = 0
for (const c of lib.list()) {
  const raw = lib.read(c.id)
  const r = migrateCardSections(raw)
  if (!r.changed) continue
  changed += 1
  if (apply) lib.update(c.id, r.markdown)
  console.log((apply ? "已补" : "待补") + ":", c.name, r.added.join(","))
}
console.log("合计", changed, "张卡；" + (apply ? "已写入" : "dry-run，加 --apply 写入"))
