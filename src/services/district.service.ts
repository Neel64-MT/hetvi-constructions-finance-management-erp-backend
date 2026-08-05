import type { District } from '@prisma/client'
import type { Request } from 'express'
import { AuditAction } from '../enums/auditAction.enum.js'
import { districtRepository } from '../repositories/district.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import type { CreateDistrictBody, ListDistrictsQuery, UpdateDistrictBody } from '../validators/district.validator.js'

export interface DistrictDto {
  id: string
  name: string
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

function mapDistrict(row: District): DistrictDto {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export class DistrictService {
  private listWhere(query: ListDistrictsQuery) {
    return {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}),
    }
  }

  async list(query: ListDistrictsQuery) {
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await districtRepository.list(this.listWhere(query), skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapDistrict), query.page, query.limit, total)
  }

  async getById(id: string): Promise<DistrictDto> {
    const row = await districtRepository.findById(id)
    if (!row) throw new NotFoundError('District not found')
    return mapDistrict(row)
  }

  async create(body: CreateDistrictBody, req: Request): Promise<DistrictDto> {
    const name = body.name.trim()
    const dup = await districtRepository.findByNameInsensitive(name)
    if (dup) throw new ConflictError('A district with this name already exists')
    const row = await districtRepository.create({
      name,
      status: body.status ?? 'active',
    })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'district', row.id)
    return mapDistrict(row)
  }

  async update(id: string, body: UpdateDistrictBody, req: Request): Promise<DistrictDto> {
    const current = await districtRepository.findById(id)
    if (!current) throw new NotFoundError('District not found')
    if (body.name) {
      const dup = await districtRepository.findByNameInsensitive(body.name)
      if (dup && dup.id !== id) throw new ConflictError('A district with this name already exists')
    }
    const row = await districtRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'district', id)
    return mapDistrict(row)
  }

  async setStatus(id: string, status: 'active' | 'inactive', req: Request): Promise<DistrictDto> {
    const current = await districtRepository.findById(id)
    if (!current) throw new NotFoundError('District not found')
    const row = await districtRepository.update(id, { status })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'district', id, { status })
    return mapDistrict(row)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await districtRepository.findById(id)
    if (!current) throw new NotFoundError('District not found')
    await districtRepository.softDelete(id)
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'district', id)
  }
}

export const districtService = new DistrictService()
