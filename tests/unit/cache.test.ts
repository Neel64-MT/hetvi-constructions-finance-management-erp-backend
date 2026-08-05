import { describe, expect, it } from 'vitest'
import { InMemoryCacheProvider } from '../../src/services/common/cache/inMemoryCacheProvider.js'

describe('InMemoryCacheProvider', () => {
  it('stores and retrieves values', async () => {
    const cache = new InMemoryCacheProvider()
    await cache.set('k', { a: 1 }, 5_000)
    expect(await cache.get<{ a: number }>('k')).toEqual({ a: 1 })
  })

  it('expires values', async () => {
    const cache = new InMemoryCacheProvider()
    await cache.set('k', 'v', 10)
    await new Promise((r) => setTimeout(r, 20))
    expect(await cache.get('k')).toBeNull()
  })

  it('deletes by prefix', async () => {
    const cache = new InMemoryCacheProvider()
    await cache.set('perm:roles:a', ['x'], 5_000)
    await cache.set('perm:roles:b', ['y'], 5_000)
    await cache.set('other', 1, 5_000)
    await cache.delByPrefix('perm:roles:')
    expect(await cache.get('perm:roles:a')).toBeNull()
    expect(await cache.get('other')).toBe(1)
  })
})
