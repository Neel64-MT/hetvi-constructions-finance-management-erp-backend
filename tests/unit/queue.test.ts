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

  it('does not run jobs enqueued on a different queue instance (handler orphan)', async () => {
    const registered = new InProcessQueue(2)
    const live = new InProcessQueue(2)
    let seen = ''
    registered.register('import.process', async (job) => {
      seen = String(job.payload.jobId)
    })
    // Mimics initJobQueue() replacing the queue after module-load registration.
    live.enqueue('import.process', { jobId: 'stuck-job' })
    await new Promise((r) => setTimeout(r, 50))
    expect(seen).toBe('')
    await registered.close()
    await live.close()
  })
})
