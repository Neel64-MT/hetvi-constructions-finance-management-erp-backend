import { investorRepository } from '../../repositories/investor.repository.js'
import { NotFoundError, ValidationAppError } from '../../shared/exceptions/AppError.js'
import type { UnresolvedInvestorAlias } from './types.js'

export type InvestorAliasMap = Record<string, string>

export function normInvestorAlias(s: string): string {
  return s.trim().toLowerCase()
}

export function parseInvestorAliasMap(mapping: Record<string, unknown>): InvestorAliasMap {
  const raw = mapping.investorAliases
  if (!raw || typeof raw !== 'object') return {}
  const out: InvestorAliasMap = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) out[normInvestorAlias(k)] = v
  }
  return out
}

export function bumpInvestorUnresolved(
  map: Map<string, UnresolvedInvestorAlias>,
  alias: string,
  excelRow: number,
): void {
  const key = normInvestorAlias(alias)
  if (!key) return
  const cur = map.get(key) ?? { alias: alias.trim(), rowCount: 0, sampleRows: [] }
  cur.rowCount += 1
  if (cur.sampleRows.length < 5) cur.sampleRows.push(excelRow)
  map.set(key, cur)
}

export function resolveInvestorId(
  partyName: string,
  investorsByName: Map<string, { id: string; name: string }>,
  aliases: InvestorAliasMap,
): string | undefined {
  const key = normInvestorAlias(partyName)
  if (!key) return undefined
  if (aliases[key]) return aliases[key]
  return investorsByName.get(key)?.id
}

export async function validateActiveInvestor(investorId: string): Promise<void> {
  const row = await investorRepository.findById(investorId)
  if (!row) throw new NotFoundError('Investor not found')
  if (row.status !== 'active') {
    throw new ValidationAppError('Investor is not active', { investorId: 'Inactive' })
  }
}
