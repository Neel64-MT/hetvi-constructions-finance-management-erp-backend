export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function signedAmount(entryType: 'credit' | 'debit', amount: number): number {
  return entryType === 'credit' ? amount : -amount
}

export function decimalToNumber(value: { toNumber(): number }): number {
  return value.toNumber()
}

export function parseDateOnly(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`)
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10)
}
