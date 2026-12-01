#!/usr/bin/env node
/** v50 本地 embedding 门禁：模型不在时明确 skip，不伪造可用。 */
import { resolveModel } from '../lib/sem/embedding.js'

const m = resolveModel()
if (!m.ok) {
  console.log(`⏭️ 本地 embedding 模型未安装（${m.reason}）；跳过，不计 pass`)
  process.exit(0)
}
console.log(`✅ 本地 embedding 模型：${m.dir} sha=${String(m.sha256).slice(0, 12)}`)
