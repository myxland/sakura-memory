/** P2-1：未完话题重提时机；只给候选，不自动刷屏。 */
export function planTopicTiming({ nowMs, lastAt = 0, openLoops = [], scene = 'private' } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const gap = Math.max(0, now - (Number(lastAt) || 0))
  const loops = (openLoops ?? []).filter((x) => x && x.status !== 'closed')
  const quiet = scene !== 'conflict' && scene !== 'group'
  const reintroduce = quiet && loops.length > 0 && gap >= 2 * 3600 * 1000 && gap <= 7 * 86400000
  const reason = !loops.length ? 'no_open_loop' : !quiet ? 'scene_not_suitable' : gap < 2 * 3600 * 1000 ? 'too_soon' : gap > 7 * 86400000 ? 'too_old' : 'eligible'
  return { ok: true, reintroduce, reason, gapMs: gap, loop: reintroduce ? loops[0] : null }
}
