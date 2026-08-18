import { env, hasRedis } from '../../config/env.js'
import { getRedisSync } from '../../config/redis.js'

type FailureState = {
  count: number
  windowStartedAt: number
  lockedUntil?: number
}

const memoryStore = new Map<string, FailureState>()

function keyFor(emailOrKey: string): string {
  return `loginprot:${emailOrKey.toLowerCase()}`
}

async function getState(key: string): Promise<FailureState | null> {
  const redis = hasRedis() ? getRedisSync() : null
  if (redis) {
    const raw = await redis.get(key)
    if (!raw) return null
    try {
      return JSON.parse(raw) as FailureState
    } catch {
      return null
    }
  }
  return memoryStore.get(key) ?? null
}

async function setState(key: string, state: FailureState, ttlMs: number): Promise<void> {
  const redis = hasRedis() ? getRedisSync() : null
  if (redis) {
    await redis.set(key, JSON.stringify(state), 'PX', Math.max(ttlMs, 1_000))
    return
  }
  memoryStore.set(key, state)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class LoginProtectionService {
  async checkLockout(emailOrKey: string): Promise<{ locked: boolean; remainingMs: number }> {
    const key = keyFor(emailOrKey)
    const state = await getState(key)
    if (!state?.lockedUntil) return { locked: false, remainingMs: 0 }
    const remaining = state.lockedUntil - Date.now()
    if (remaining <= 0) {
      await this.clearFailures(emailOrKey)
      return { locked: false, remainingMs: 0 }
    }
    return { locked: true, remainingMs: remaining }
  }

  async recordFailure(emailOrKey: string): Promise<number> {
    const key = keyFor(emailOrKey)
    const now = Date.now()
    let state = await getState(key)

    if (!state || now - state.windowStartedAt > env.LOGIN_FAILURE_WINDOW_MS) {
      state = { count: 0, windowStartedAt: now }
    }

    state.count += 1
    if (state.count >= env.LOGIN_MAX_FAILURES) {
      state.lockedUntil = now + env.LOGIN_LOCKOUT_MS
    }

    const ttl = Math.max(
      env.LOGIN_FAILURE_WINDOW_MS,
      state.lockedUntil ? state.lockedUntil - now : 0,
    )
    await setState(key, state, ttl)
    return state.count
  }

  async clearFailures(emailOrKey: string): Promise<void> {
    const key = keyFor(emailOrKey)
    const redis = hasRedis() ? getRedisSync() : null
    if (redis) {
      await redis.del(key)
      return
    }
    memoryStore.delete(key)
  }

  /** Progressive delay: min(2^failures * 100ms, 5s). */
  async applyProgressiveDelay(failures: number): Promise<void> {
    const delay = Math.min(2 ** Math.max(failures, 1) * 100, 5_000)
    await sleep(delay)
  }
}

export const loginProtectionService = new LoginProtectionService()
