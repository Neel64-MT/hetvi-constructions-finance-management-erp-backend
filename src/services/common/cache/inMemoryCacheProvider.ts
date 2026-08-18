import type { CacheProvider } from './cacheProvider.js'

type Entry = { value: unknown; expiresAt: number }

export class InMemoryCacheProvider implements CacheProvider {
  readonly name = 'memory' as const
  private readonly store = new Map<string, Entry>()

  async get<T>(key: string): Promise<T | null> {
    const hit = this.store.get(key)
    if (!hit) return null
    if (hit.expiresAt <= Date.now()) {
      this.store.delete(key)
      return null
    }
    return hit.value as T
  }

  async set<T>(key: string, value: T, ttlMs = 60_000): Promise<void> {
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs })
  }

  async del(key: string): Promise<void> {
    this.store.delete(key)
  }

  async delByPrefix(prefix: string): Promise<void> {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) this.store.delete(key)
    }
  }
}
