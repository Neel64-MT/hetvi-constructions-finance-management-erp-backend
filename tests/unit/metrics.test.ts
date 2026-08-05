import { describe, expect, it } from 'vitest'
import {
  incCounter,
  recordHttpRequest,
  renderPrometheusMetrics,
  resetMetricsForTests,
} from '../../src/services/common/metrics/metricsRegistry.js'

describe('metricsRegistry', () => {
  it('renders prometheus text with counters', () => {
    resetMetricsForTests()
    incCounter('http_requests_total', { method: 'GET', route: '/x', status: '200' })
    recordHttpRequest('GET', '/api/v1/health', 200, 12.5)
    const text = renderPrometheusMetrics()
    expect(text).toContain('http_requests_total')
    expect(text).toContain('process_uptime_seconds')
  })
})
