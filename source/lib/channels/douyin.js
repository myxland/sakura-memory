/** v37.6 抖音：只读；评论/私信后续接独立进程。 */
import { createReadOnlyAdapter } from './read-only.js'

export function createDouyinAdapter(opts = {}) {
  const base = createReadOnlyAdapter({ id: 'douyin', name: '抖音', ...opts })
  return { ...base, memoryPolicy: 'isolated' }
}
