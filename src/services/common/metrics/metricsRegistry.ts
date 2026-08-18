type Counter = Map<string, number>
type DurationBucket = Map<string, { count: number; sum: number; max: number }>

const counters: Counter = new Map()
const durations: DurationBucket = new Map()
const startedAt = Date.now()

function labelKey(name: string, labels?: Record<string, string>): string {
  if (!labels || Object.keys(labels).length === 0) return name
  const parts = Object.entries(labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}="${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`)
    .join(',')
  return `${name}{${parts}}`
}

export function incCounter(name: string, labels?: Record<string, string>, by = 1): void {
  const key = labelKey(name, labels)
  counters.set(key, (counters.get(key) ?? 0) + by)
}

export function observeDuration(name: string, durationMs: number, labels?: Record<string, string>): void {
  const key = labelKey(name, labels)
  const cur = durations.get(key) ?? { count: 0, sum: 0, max: 0 }
  cur.count += 1
  cur.sum += durationMs
  cur.max = Math.max(cur.max, durationMs)
  durations.set(key, cur)
}

export function recordHttpRequest(method: string, route: string, status: number, durationMs: number): void {
  const labels = {
    method,
    route: route.slice(0, 120),
    status: String(status),
  }
  incCounter('http_requests_total', labels)
  observeDuration('http_request_duration_ms', durationMs, {
    method,
    route: route.slice(0, 120),
  })
  if (status >= 500) incCounter('http_errors_total', { method, status: String(status) })
}

/** Prometheus text exposition format */
export function renderPrometheusMetrics(): string {
  const lines: string[] = [
    '# HELP process_uptime_seconds Process uptime in seconds',
    '# TYPE process_uptime_seconds gauge',
    `process_uptime_seconds ${((Date.now() - startedAt) / 1000).toFixed(3)}`,
    '# HELP process_resident_memory_bytes Resident set size',
    '# TYPE process_resident_memory_bytes gauge',
    `process_resident_memory_bytes ${process.memoryUsage().rss}`,
    '# HELP http_requests_total Total HTTP requests',
    '# TYPE http_requests_total counter',
  ]

  for (const [key, value] of counters) {
    if (key.startsWith('http_requests_total')) {
      lines.push(`${key} ${value}`)
    }
  }

  lines.push('# HELP http_errors_total Total HTTP 5xx responses')
  lines.push('# TYPE http_errors_total counter')
  for (const [key, value] of counters) {
    if (key.startsWith('http_errors_total')) {
      lines.push(`${key} ${value}`)
    }
  }

  lines.push('# HELP http_request_duration_ms_sum Request duration sum in ms')
  lines.push('# TYPE http_request_duration_ms_sum gauge')
  lines.push('# HELP http_request_duration_ms_count Request duration sample count')
  lines.push('# TYPE http_request_duration_ms_count counter')
  lines.push('# HELP http_request_duration_ms_max Request duration max in ms')
  lines.push('# TYPE http_request_duration_ms_max gauge')

  for (const [key, bucket] of durations) {
    const labels = key.includes('{') ? key.slice(key.indexOf('{')) : ''
    lines.push(`http_request_duration_ms_sum${labels} ${bucket.sum.toFixed(3)}`)
    lines.push(`http_request_duration_ms_count${labels} ${bucket.count}`)
    lines.push(`http_request_duration_ms_max${labels} ${bucket.max.toFixed(3)}`)
  }

  return `${lines.join('\n')}\n`
}

export function resetMetricsForTests(): void {
  counters.clear()
  durations.clear()
}
