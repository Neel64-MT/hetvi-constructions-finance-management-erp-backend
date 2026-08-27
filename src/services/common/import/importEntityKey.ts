import {
  isBlankPlaceholderCell,
  isNonSitePlaceholderName,
  normalizePlaceholderCell,
} from './excelCells.js'

export type ImportEntityKeyParts = {
  siteName?: string | null
  contractor?: string | null
  partyName?: string | null
}

/**
 * Resolve Loan / Investor match key from an Excel row:
 * 1. Site Name when it is a real name (not Loan / Investment / Investor / Upad / blank)
 * 2. Else Contractor when present
 * 3. Else Party Name
 */
export function resolveImportPartyKey(parts: ImportEntityKeyParts): string {
  const site = normalizePlaceholderCell(String(parts.siteName ?? ''))
  if (site && !isNonSitePlaceholderName(site)) return site.trim()

  const contractor = normalizePlaceholderCell(String(parts.contractor ?? ''))
  if (contractor && !isBlankPlaceholderCell(contractor)) return contractor.trim()

  const party = normalizePlaceholderCell(String(parts.partyName ?? ''))
  return party.trim()
}
