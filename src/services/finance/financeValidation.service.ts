import type { Prisma } from '@prisma/client'
import { agencyRepository } from '../../repositories/agency.repository.js'
import { bankRepository } from '../../repositories/bank.repository.js'
import { categoryRepository } from '../../repositories/category.repository.js'
import { districtRepository } from '../../repositories/district.repository.js'
import { subCategoryRepository } from '../../repositories/subCategory.repository.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../../shared/exceptions/AppError.js'

export async function assertManualSource(source: string): Promise<void> {
  if (source !== 'manual' && source !== 'import') {
    throw new ConflictError('Only manual or imported entries can be modified or deleted')
  }
}

/** Income entries do not use category/subcategory — force null regardless of payload. */
export function categoryFieldsForFlow(
  flowType: 'income' | 'expense' | null | undefined,
  categoryId?: string | null,
  subCategoryIds?: string[] | null,
): { categoryId: string | null; subCategoryIds: string[] } {
  if (flowType === 'income') return { categoryId: null, subCategoryIds: [] }
  const unique = [...new Set((subCategoryIds ?? []).filter((id): id is string => Boolean(id)))]
  return { categoryId: categoryId ?? null, subCategoryIds: unique }
}

export async function validateCategoryPair(
  categoryId: string | null | undefined,
  subCategoryId: string | null | undefined,
): Promise<void> {
  if (!categoryId && !subCategoryId) return
  if (subCategoryId && !categoryId) {
    throw new ValidationAppError('Category is required when sub category is set', {
      categoryId: 'Required',
    })
  }
  if (categoryId) {
    const cat = await categoryRepository.findById(categoryId)
    if (!cat) throw new NotFoundError('Category not found')
  }
  if (subCategoryId) {
    const sub = await subCategoryRepository.findById(subCategoryId)
    if (!sub) throw new NotFoundError('Sub category not found')
    if (categoryId && sub.categoryId !== categoryId) {
      throw new ValidationAppError('Sub category does not belong to the selected category', {
        subCategoryId: 'Invalid for category',
      })
    }
  }
}

/** Validate zero-or-more sub categories under one category. */
export async function validateCategorySubCategories(
  categoryId: string | null | undefined,
  subCategoryIds: string[] | null | undefined,
): Promise<void> {
  const ids = [...new Set((subCategoryIds ?? []).filter((id): id is string => Boolean(id)))]
  if (!categoryId && ids.length === 0) return
  if (ids.length > 0 && !categoryId) {
    throw new ValidationAppError('Category is required when sub category is set', {
      categoryId: 'Required',
    })
  }
  if (categoryId) {
    const cat = await categoryRepository.findById(categoryId)
    if (!cat) throw new NotFoundError('Category not found')
  }
  for (const subCategoryId of ids) {
    await validateCategoryPair(categoryId, subCategoryId)
  }
}

export async function validateAgencyDistrict(
  agencyId: string | null | undefined,
  districtId: string | null | undefined,
): Promise<{ agencyId: string | null; districtId: string | null }> {
  if (!agencyId && !districtId) return { agencyId: null, districtId: null }
  if (agencyId) {
    const agency = await agencyRepository.findById(agencyId)
    if (!agency) throw new NotFoundError('Agency not found')
    if (districtId && agency.districtId !== districtId) {
      throw new ValidationAppError('District does not match agency', { districtId: 'Mismatch' })
    }
    return { agencyId, districtId: districtId ?? agency.districtId }
  }
  if (districtId) {
    const district = await districtRepository.findById(districtId)
    if (!district) throw new NotFoundError('District not found')
    return { agencyId: null, districtId }
  }
  return { agencyId: null, districtId: null }
}

export async function validateSiteRefPair(
  siteId: string | null | undefined,
  refSiteId: string | null | undefined,
): Promise<void> {
  if (!refSiteId) return
  if (!siteId) {
    throw new ValidationAppError('Main site is required when reference site is set', {
      siteId: 'Required',
    })
  }
  const { prisma } = await import('../../database/prisma.client.js')
  const refSite = await prisma.secondarySite.findFirst({
    where: { id: refSiteId, deletedAt: null, status: 'active' },
    select: { siteId: true },
  })
  if (!refSite) throw new NotFoundError('Reference site not found')
  if (refSite.siteId !== siteId) {
    throw new ValidationAppError('Reference site does not belong to the selected main site', {
      refSiteId: 'Invalid for site',
    })
  }
}

export async function validateActiveBank(bankId: string): Promise<void> {
  const bank = await bankRepository.findById(bankId)
  if (!bank) throw new NotFoundError('Bank not found')
  if (bank.status !== 'active') {
    throw new ConflictError('Bank is not active')
  }
}

export async function validateActivePartner(partnerId: string): Promise<void> {
  const { partnerRepository } = await import('../../repositories/partner.repository.js')
  const partner = await partnerRepository.findById(partnerId)
  if (!partner) throw new NotFoundError('Partner not found')
  if (partner.status !== 'active') {
    throw new ConflictError('Partner is not active')
  }
}

export async function validateActiveVendor(vendorId: string): Promise<void> {
  const { prisma } = await import('../../database/prisma.client.js')
  const vendor = await prisma.vendor.findFirst({
    where: { id: vendorId, deletedAt: null, status: 'active' },
    select: { id: true },
  })
  if (!vendor) throw new NotFoundError('Vendor not found or inactive')
}

export async function assertIdempotencyFree(
  tx: Prisma.TransactionClient,
  table: 'bank' | 'cash',
  createdById: string | undefined,
  idempotencyKey: string | undefined,
): Promise<void> {
  if (!idempotencyKey || !createdById) return
  const existing =
    table === 'bank'
      ? await tx.bankEntry.findFirst({
          where: { createdById, idempotencyKey, deletedAt: null },
        })
      : await tx.cashEntry.findFirst({
          where: { createdById, idempotencyKey, deletedAt: null },
        })
  if (existing) {
    throw new ConflictError('Duplicate request', { idempotencyKey })
  }
}
