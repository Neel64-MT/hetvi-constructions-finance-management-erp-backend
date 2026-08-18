export function buildSkipTake(page: number, limit: number): { skip: number; take: number } {
  const safePage = Math.max(1, page)
  const safeLimit = Math.min(100, Math.max(1, limit))
  return { skip: (safePage - 1) * safeLimit, take: safeLimit }
}

export function buildOrderBy<T extends string>(
  sortBy: T,
  sortOrder: 'asc' | 'desc' = 'asc',
): Record<T, 'asc' | 'desc'> {
  return { [sortBy]: sortOrder } as Record<T, 'asc' | 'desc'>
}

/** Split search into terms for multi-column OR matching. */
export function parseMultiSearch(search?: string): string[] {
  if (!search?.trim()) return []
  return search
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 5)
}

export function parseDateOnlySafe(value?: string): Date | undefined {
  if (!value) return undefined
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return undefined
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return Number.isNaN(d.getTime()) ? undefined : d
}

export function paginatedResult<T>(items: T[], page: number, limit: number, total: number) {
  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / Math.max(1, limit))),
  }
}
