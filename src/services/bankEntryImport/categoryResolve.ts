import { categoryRepository } from '../../repositories/category.repository.js'
import { subCategoryRepository } from '../../repositories/subCategory.repository.js'
import { NotFoundError, ValidationAppError } from '../../shared/exceptions/AppError.js'
import { normalizePlaceholderCell } from '../common/import/excelCells.js'
import { validateCategoryPair } from '../finance/financeValidation.service.js'
import type {
  CategoryAliasMap,
  SubCategoryAliasMap,
  UnresolvedCategoryAlias,
  UnresolvedSubCategoryAlias,
} from './types.js'

export function normAlias(s: string): string {
  return s.trim().toLowerCase()
}

/**
 * Split Excel Details-T into multiple sub-category aliases.
 * Commas separate values: "Repairing, Jointing" → ["Repairing", "Jointing"].
 * Trims, drops blanks / dash placeholders, dedupes by normalized name.
 */
export function splitDetailsSubAliases(detailsT: string): string[] {
  const raw = detailsT.trim()
  if (!raw) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(',')) {
    const display = normalizePlaceholderCell(part)
    if (!display) continue
    const key = normAlias(display)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(display)
  }
  return out
}

export function subCategoryAliasKey(particularAlias: string, detailsAlias: string): string {
  return `${normAlias(particularAlias)}::${normAlias(detailsAlias)}`
}

export function parseCategoryAliasMap(mapping: Record<string, unknown>): CategoryAliasMap {
  const raw = mapping.categoryAliases
  if (!raw || typeof raw !== 'object') return {}
  const out: CategoryAliasMap = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) out[normAlias(k)] = v
  }
  return out
}

export function parseSubCategoryAliasMap(mapping: Record<string, unknown>): SubCategoryAliasMap {
  const raw = mapping.subCategoryAliases
  if (!raw || typeof raw !== 'object') return {}
  const out: SubCategoryAliasMap = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue
    const row = v as { categoryId?: unknown; subCategoryId?: unknown }
    if (typeof row.categoryId === 'string' && typeof row.subCategoryId === 'string') {
      out[normAlias(k)] = { categoryId: row.categoryId, subCategoryId: row.subCategoryId }
    }
  }
  return out
}

export function bumpCategoryUnresolved(
  map: Map<string, UnresolvedCategoryAlias>,
  alias: string,
  excelRow: number,
): void {
  const key = normAlias(alias)
  const display = alias.trim()
  const cur = map.get(key) ?? { alias: display, rowCount: 0, sampleRows: [] }
  cur.rowCount += 1
  if (cur.sampleRows.length < 5) cur.sampleRows.push(excelRow)
  map.set(key, cur)
}

export function bumpSubCategoryUnresolved(
  map: Map<string, UnresolvedSubCategoryAlias>,
  particularAlias: string,
  detailsAlias: string,
  excelRow: number,
  categoryId?: string,
): void {
  const key = subCategoryAliasKey(particularAlias, detailsAlias)
  const cur = map.get(key) ?? {
    particularAlias: particularAlias.trim(),
    alias: detailsAlias.trim(),
    categoryId,
    rowCount: 0,
    sampleRows: [],
  }
  if (categoryId && !cur.categoryId) cur.categoryId = categoryId
  cur.rowCount += 1
  if (cur.sampleRows.length < 5) cur.sampleRows.push(excelRow)
  map.set(key, cur)
}

export async function validateActiveCategory(categoryId: string): Promise<void> {
  const cat = await categoryRepository.findById(categoryId)
  if (!cat || cat.deletedAt) throw new NotFoundError('Category not found')
  if (cat.status !== 'active') {
    throw new ValidationAppError('Category is not active', { categoryId: 'Inactive' })
  }
}

export async function validateActiveSubCategory(subCategoryId: string): Promise<void> {
  const sub = await subCategoryRepository.findById(subCategoryId)
  if (!sub || sub.deletedAt) throw new NotFoundError('Sub category not found')
  if (sub.status !== 'active') {
    throw new ValidationAppError('Sub category is not active', { subCategoryId: 'Inactive' })
  }
}

export async function validateCategoryMappingPair(
  categoryId: string,
  subCategoryId: string,
): Promise<void> {
  await validateActiveCategory(categoryId)
  await validateActiveSubCategory(subCategoryId)
  await validateCategoryPair(categoryId, subCategoryId)
}

export function resolveExpenseCategoryIds(
  particular: string,
  detailsT: string,
  masters: {
    categoriesByName: Map<string, { id: string; name: string }>
    subCategoriesByKey: Map<string, { id: string; categoryId: string; name: string }>
  },
  categoryAliases: CategoryAliasMap,
  subCategoryAliases: SubCategoryAliasMap,
): { categoryId?: string; subCategoryIds: string[]; unresolvedDetailAliases: string[] } {
  const particularKey = normAlias(particular)

  let categoryId: string | undefined
  const matchedCat = masters.categoriesByName.get(particularKey)
  if (matchedCat) categoryId = matchedCat.id
  else if (categoryAliases[particularKey]) categoryId = categoryAliases[particularKey]

  const detailAliases = splitDetailsSubAliases(detailsT)
  const subCategoryIds: string[] = []
  const unresolvedDetailAliases: string[] = []

  for (const detailAlias of detailAliases) {
    const subKey = subCategoryAliasKey(particular, detailAlias)
    let subCategoryId: string | undefined
    const subAlias = subCategoryAliases[subKey]
    if (subAlias) {
      if (!categoryId) categoryId = subAlias.categoryId
      if (subAlias.categoryId === categoryId) subCategoryId = subAlias.subCategoryId
    }
    if (categoryId && !subCategoryId) {
      const matchedSub = masters.subCategoriesByKey.get(`${categoryId}::${normAlias(detailAlias)}`)
      if (matchedSub) subCategoryId = matchedSub.id
    }
    if (subCategoryId) {
      if (!subCategoryIds.includes(subCategoryId)) subCategoryIds.push(subCategoryId)
    } else {
      unresolvedDetailAliases.push(detailAlias)
    }
  }

  return { categoryId, subCategoryIds, unresolvedDetailAliases }
}
