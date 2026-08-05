import type { Redis } from 'ioredis'
import type { CacheProvider } from './cacheProvider.js'

export class RedisCacheProvider implements CacheProvider {
  readonly name = 'redis' as const

  constructor(private readonly redis: Redis) {}

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.redis.get(key)
    if (raw == null) return null
    try {
      return JSON.parse(raw) as T
    } catch {
      return null
    }
  }

  async set<T>(key: string, value: T, ttlMs = 60_000): Promise<void> {
    const ttlSec = Math.max(1, Math.ceil(ttlMs / 1000))
    await this.redis.setex(key, ttlSec, JSON.stringify(value))
  }

  async del(key: string): Promise<void> {
    await this.redis.del(key)
  }

  async delByPrefix(prefix: string): Promise<void> {
    const keys = await this.redis.keys(`${prefix}*`)
    if (keys.length) await this.redis.del(...keys)
  }

  async close(): Promise<void> {
    // shared client lifecycle managed by redis.ts
  }
}
