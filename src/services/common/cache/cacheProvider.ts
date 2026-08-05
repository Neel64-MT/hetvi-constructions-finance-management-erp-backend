export interface CacheProvider {
  readonly name: 'memory' | 'redis'
  get<T>(key: string): Promise<T | null>
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>
  del(key: string): Promise<void>
  delByPrefix(prefix: string): Promise<void>
  close?(): Promise<void>
}

export const CACHE_KEYS = {
  permissions: (roleCodes: string[]) => `perm:roles:${[...roleCodes].sort().join(',')}`,
  lookupsMasters: 'lookups:masters',
  dashboardSummary: 'dashboard:summary',
  userSession: (userId: string) => `user:session:${userId}`,
} as const
