import { describe, expect, it } from 'vitest'
import { InProcessQueue } from '../../src/services/common/queue/inProcessQueue.js'

describe('InProcessQueue', () => {
  it('processes registered jobs', async () => {
    const q = new InProcessQueue(2)
    let seen = ''
    q.register('test.job', async (job) => {
      seen = String(job.payload.value)
    })
    q.enqueue('test.job', { value: 'ok' })
    await new Promise((r) => setTimeout(r, 50))
    expect(seen).toBe('ok')
    await q.close()
  })
})
