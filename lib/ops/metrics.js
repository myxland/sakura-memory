/**
 * 进程内运行指标：计数器、仪表、耗时观测。
 *
 * 约束：
 * - 不存储正文或敏感文本；标签值只允许短字符串，超长截断；
 * - 键数量有上限，避免错误标签导致无界增长；
 * - 纯内存、同步、零依赖；快照可直接进诊断包/HTTP 响应。
 */

const NAME_RE = /^[a-zA-Z0-9_.-]{1,80}$/
const MAX_LABEL_VALUE = 80
const MAX_LABELS = 12
const MAX_SERIES = 2000

function cleanLabelValue(v) {
  const s = typeof v === 'string' ? v : String(v ?? '')
  return s.replace(/[\r\n]+/g, ' ').slice(0, MAX_LABEL_VALUE)
}

function normalizeLabels(labels) {
  const out = {}
  if (!labels || typeof labels !== 'object' || Array.isArray(labels)) return out
  const keys = Object.keys(labels).sort().slice(0, MAX_LABELS)
  for (const k of keys) {
    if (!k || !/^[a-zA-Z0-9_.-]{1,40}$/.test(k)) continue
    out[k] = cleanLabelValue(labels[k])
  }
  return out
}

function seriesKey(name, labels) {
  const entries = Object.entries(labels)
  if (!entries.length) return name
  return name + '{' + entries.map(([k, v]) => `${k}=${v}`).join(',') + '}'
}

function emptySeries(name, labels, type) {
  return { name, labels, type, count: 0, sum: 0, min: null, max: null, last: null, updated_at: null }
}

export function createMetrics({ now = () => Date.now(), maxSeries = MAX_SERIES } = {}) {
  const series = new Map()
  let dropped = 0

  function getSeries(name, labels, type) {
    if (typeof name !== 'string' || !NAME_RE.test(name)) return null
    const clean = normalizeLabels(labels)
    const key = seriesKey(name, clean)
    let s = series.get(key)
    if (!s) {
      if (series.size >= maxSeries) {
        dropped += 1
        return null
      }
      s = emptySeries(name, clean, type)
      series.set(key, s)
    }
    return s
  }

  function touch(s, value) {
    const at = new Date(Number(now()) || Date.now()).toISOString()
    s.count += 1
    s.sum += value
    s.last = value
    s.min = s.min === null ? value : Math.min(s.min, value)
    s.max = s.max === null ? value : Math.max(s.max, value)
    s.updated_at = at
  }

  const api = {
    /** 计数累加（默认 +1） */
    inc(name, value = 1, labels = {}) {
      const n = Number(value)
      if (!Number.isFinite(n)) return
      const s = getSeries(name, labels, 'counter')
      if (s) touch(s, n)
    },
    /** 观测数值（耗时、条数等） */
    observe(name, value, labels = {}) {
      const n = Number(value)
      if (!Number.isFinite(n)) return
      const s = getSeries(name, labels, 'observation')
      if (s) touch(s, n)
    },
    /** 设置仪表当前值（覆盖 last；仍保留 count/最近值） */
    set(name, value, labels = {}) {
      const n = Number(value)
      if (!Number.isFinite(n)) return
      const s = getSeries(name, labels, 'gauge')
      if (!s) return
      const at = new Date(Number(now()) || Date.now()).toISOString()
      s.count += 1
      s.sum = s.sum + n - (s.last ?? 0)
      s.last = n
      s.min = s.min === null ? n : Math.min(s.min, n)
      s.max = s.max === null ? n : Math.max(s.max, n)
      s.updated_at = at
    },
    /** 返回计时器函数：stop() 记录耗时并返回毫秒数 */
    startTimer(name, labels = {}) {
      const t0 = Number(now()) || Date.now()
      return () => {
        const ms = Math.max(0, (Number(now()) || Date.now()) - t0)
        api.observe(name, ms, labels)
        return ms
      }
    },
    async withTimer(name, fn, labels = {}) {
      const stop = api.startTimer(name, labels)
      try {
        return await fn()
      } finally {
        stop()
      }
    },
    snapshot() {
      const entries = [...series.values()].map((s) => ({
        name: s.name,
        labels: s.labels,
        type: s.type,
        count: s.count,
        sum: s.sum,
        min: s.min,
        max: s.max,
        last: s.last,
        avg: s.count > 0 ? s.sum / s.count : null,
        updated_at: s.updated_at,
      }))
      entries.sort((a, b) => {
        const ka = seriesKey(a.name, a.labels)
        const kb = seriesKey(b.name, b.labels)
        return ka.localeCompare(kb)
      })
      return {
        at: new Date(Number(now()) || Date.now()).toISOString(),
        series_count: entries.length,
        dropped: dropped,
        entries,
      }
    },
    reset() {
      series.clear()
      dropped = 0
    },
  }
  return api
}

export const __internals = { normalizeLabels, seriesKey, NAME_RE }
