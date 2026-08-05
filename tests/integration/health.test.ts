import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../../src/app.js'

describe('health endpoints', () => {
  const app = createApp()

  it('GET /api/v1/health/live returns ok without DB', async () => {
    const res = await request(app).get('/api/v1/health/live')
    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.status).toBe('ok')
  })
})
