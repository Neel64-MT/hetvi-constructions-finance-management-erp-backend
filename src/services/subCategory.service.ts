import type { Request } from 'express'
import { AuditAction } from '../enums/auditAction.enum.js'
import { categoryRepository } from '../repositories/category.repository.js'
import { subCategoryRepository, type SubCategoryWithCategory } from '../repositories/subCategory.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import type {
  CreateSubCategoryBody,
  ListSubCategoriesQuery,
  UpdateSubCategoryBody,
} from '../validators/subCategory.validator.js'

export interface SubCategoryDto {
  id: string
  categoryId: string
  categoryName: string
  name: string
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

function mapSubCategory(row: SubCategoryWithCategory): SubCategoryDto {
  return {
    id: row.id,
    categoryId: row.categoryId,
    categoryName: row.category.name,
    name: row.name,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export class SubCategoryService {
  private listWhere(query: ListSubCategoriesQuery) {
    return {
      ...(query.status ? { status: query.status } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}),
    }
  }

  async list(query: ListSubCategoriesQuery) {
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await subCategoryRepository.list(this.listWhere(query), skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapSubCategory), query.page, query.limit, total)
  }

  async getById(id: string): Promise<SubCategoryDto> {
    const row = await subCategoryRepository.findById(id)
    if (!row) throw new NotFoundError('Sub category not found')
    return mapSubCategory(row)
  }

  private async assertCategory(categoryId: string) {
    const category = await categoryRepository.findById(categoryId)
    if (!category) throw new ValidationAppError('Invalid category', { field: 'categoryId' })
    if (category.status !== 'active') {
      throw new ValidationAppError('Category is not active', { field: 'categoryId' })
    }
    return category
  }

  async create(body: CreateSubCategoryBody, req: Request): Promise<SubCategoryDto> {
    await this.assertCategory(body.categoryId)
    const name = body.name.trim()
    const dup = await subCategoryRepository.findByCategoryAndName(body.categoryId, name)
    if (dup) throw new ConflictError('A sub category with this name already exists under the category')
    const row = await subCategoryRepository.create({
      name,
      status: body.status ?? 'active',
      category: { connect: { id: body.categoryId } },
    })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'sub_category', row.id)
    return mapSubCategory(row)
  }

  async update(id: string, body: UpdateSubCategoryBody, req: Request): Promise<SubCategoryDto> {
    const current = await subCategoryRepository.findById(id)
    if (!current) throw new NotFoundError('Sub category not found')
    const categoryId = body.categoryId ?? current.categoryId
    if (body.categoryId) await this.assertCategory(body.categoryId)
    const name = body.name?.trim() ?? current.name
    if (body.name || body.categoryId) {
      const dup = await subCategoryRepository.findByCategoryAndName(categoryId, name)
      if (dup && dup.id !== id) {
        throw new ConflictError('A sub category with this name already exists under the category')
      }
    }
    const row = await subCategoryRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.categoryId !== undefined ? { category: { connect: { id: body.categoryId } } } : {}),
    })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'sub_category', id)
    return mapSubCategory(row)
  }

  async setStatus(id: string, status: 'active' | 'inactive', req: Request): Promise<SubCategoryDto> {
    const current = await subCategoryRepository.findById(id)
    if (!current) throw new NotFoundError('Sub category not found')
    const row = await subCategoryRepository.update(id, { status })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'sub_category', id, { status })
    return mapSubCategory(row)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await subCategoryRepository.findById(id)
    if (!current) throw new NotFoundError('Sub category not found')
    await subCategoryRepository.softDelete(id)
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'sub_category', id)
  }
}

export const subCategoryService = new SubCategoryService()
