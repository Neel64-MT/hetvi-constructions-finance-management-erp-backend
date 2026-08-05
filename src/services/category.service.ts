import type { Category } from '@prisma/client'
import type { Request } from 'express'
import { AuditAction } from '../enums/auditAction.enum.js'
import { categoryRepository } from '../repositories/category.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import type { CreateCategoryBody, ListCategoriesQuery, UpdateCategoryBody } from '../validators/category.validator.js'

export interface CategoryDto {
  id: string
  name: string
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

function mapCategory(row: Category): CategoryDto {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export class CategoryService {
  private listWhere(query: ListCategoriesQuery) {
    return {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}),
    }
  }

  async list(query: ListCategoriesQuery) {
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await categoryRepository.list(this.listWhere(query), skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapCategory), query.page, query.limit, total)
  }

  async getById(id: string): Promise<CategoryDto> {
    const row = await categoryRepository.findById(id)
    if (!row) throw new NotFoundError('Category not found')
    return mapCategory(row)
  }

  async create(body: CreateCategoryBody, req: Request): Promise<CategoryDto> {
    const name = body.name.trim()
    const dup = await categoryRepository.findByNameInsensitive(name)
    if (dup) throw new ConflictError('A category with this name already exists')
    const row = await categoryRepository.create({ name, status: body.status ?? 'active' })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'category', row.id)
    return mapCategory(row)
  }

  async update(id: string, body: UpdateCategoryBody, req: Request): Promise<CategoryDto> {
    const current = await categoryRepository.findById(id)
    if (!current) throw new NotFoundError('Category not found')
    if (body.name) {
      const dup = await categoryRepository.findByNameInsensitive(body.name)
      if (dup && dup.id !== id) throw new ConflictError('A category with this name already exists')
    }
    const row = await categoryRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'category', id)
    return mapCategory(row)
  }

  async setStatus(id: string, status: 'active' | 'inactive', req: Request): Promise<CategoryDto> {
    const current = await categoryRepository.findById(id)
    if (!current) throw new NotFoundError('Category not found')
    const row = await categoryRepository.update(id, { status })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'category', id, { status })
    return mapCategory(row)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await categoryRepository.findById(id)
    if (!current) throw new NotFoundError('Category not found')
    await categoryRepository.softDelete(id)
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'category', id)
  }
}

export const categoryService = new CategoryService()
