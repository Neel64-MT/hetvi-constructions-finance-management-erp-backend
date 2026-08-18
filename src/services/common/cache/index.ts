import { env } from '../../../config/env.js'
import { getRedis } from '../../../config/redis.js'
import type { CacheProvider } from './cacheProvider.js'
import { InMemoryCacheProvider } from './inMemoryCacheProvider.js'
import { RedisCacheProvider } from './redisCacheProvider.js'

let cache: CacheProvider = new InMemoryCacheProvider()
let initialized = false

export async function initCache(): Promise<CacheProvider> {
  if (initialized) return cache
  const redis = await getRedis()
  cache = redis ? new RedisCacheProvider(redis) : new InMemoryCacheProvider()
  initialized = true
  return cache
}

export function getCache(): CacheProvider {
  return cache
}

export function defaultTtlMs(): number {
  return env.CACHE_TTL_DEFAULT_MS
}

export async function invalidateUserSession(userId: string): Promise<void> {
  await getCache().del(`user:session:${userId}`)
}

export async function invalidatePermissionCache(): Promise<void> {
  await getCache().delByPrefix('perm:roles:')
}

export async function invalidateLookupsCache(): Promise<void> {
  await getCache().del('lookups:masters')
}

export async function invalidateDashboardCache(): Promise<void> {
  await getCache().del('dashboard:summary')
}
