import type { Request } from 'express'
import { AuditAction } from '../enums/auditAction.enum.js'
import { agencyRepository, type AgencyWithDistrict } from '../repositories/agency.repository.js'
import { districtRepository } from '../repositories/district.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import type { CreateAgencyBody, ListAgenciesQuery, UpdateAgencyBody } from '../validators/agency.validator.js'

export interface AgencyDto {
  id: string
  districtId: string | null
  districtName: string | null
  name: string
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

function mapAgency(row: AgencyWithDistrict): AgencyDto {
  return {
    id: row.id,
    districtId: row.districtId,
    districtName: row.district?.name ?? null,
    name: row.name,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export class AgencyService {
  private listWhere(query: ListAgenciesQuery) {
    return {
      ...(query.status ? { status: query.status } : {}),
      ...(query.districtId ? { districtId: query.districtId } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}),
    }
  }

  async list(query: ListAgenciesQuery) {
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await agencyRepository.list(this.listWhere(query), skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapAgency), query.page, query.limit, total)
  }

  async getById(id: string): Promise<AgencyDto> {
    const row = await agencyRepository.findById(id)
    if (!row) throw new NotFoundError('Agency not found')
    return mapAgency(row)
  }

  private async assertDistrict(districtId: string) {
    const district = await districtRepository.findById(districtId)
    if (!district) throw new ValidationAppError('Invalid district', { field: 'districtId' })
    if (district.status !== 'active') {
      throw new ValidationAppError('District is not active', { field: 'districtId' })
    }
    return district
  }

  async create(body: CreateAgencyBody, req: Request): Promise<AgencyDto> {
    const districtId = body.districtId ?? null
    if (districtId) await this.assertDistrict(districtId)
    const name = body.name.trim()
    const dup = await agencyRepository.findByDistrictAndName(districtId, name)
    if (dup) {
      // Import "Create party" and masters UX: reuse / reactivate instead of hard conflict
      if (dup.status !== 'active') {
        const row = await agencyRepository.update(dup.id, { status: 'active' })
        await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'agency', row.id)
        return mapAgency(row)
      }
      const existing = await agencyRepository.findById(dup.id)
      if (!existing) throw new NotFoundError('Agency not found')
      return mapAgency(existing)
    }
    const row = await agencyRepository.create({
      name,
      status: body.status ?? 'active',
      ...(districtId ? { district: { connect: { id: districtId } } } : {}),
    })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'agency', row.id)
    return mapAgency(row)
  }

  async update(id: string, body: UpdateAgencyBody, req: Request): Promise<AgencyDto> {
    const current = await agencyRepository.findById(id)
    if (!current) throw new NotFoundError('Agency not found')
    const districtId = body.districtId !== undefined ? (body.districtId ?? null) : current.districtId
    if (body.districtId) await this.assertDistrict(body.districtId)
    const name = body.name?.trim() ?? current.name
    if (body.name !== undefined || body.districtId !== undefined) {
      const dup = await agencyRepository.findByDistrictAndName(districtId, name)
      if (dup && dup.id !== id) {
        throw new ConflictError(
          districtId
            ? 'An agency with this name already exists in the district'
            : 'An agency with this name already exists without a district',
        )
      }
    }
    const row = await agencyRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.districtId !== undefined
        ? body.districtId
          ? { district: { connect: { id: body.districtId } } }
          : { district: { disconnect: true } }
        : {}),
    })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'agency', id)
    return mapAgency(row)
  }

  async setStatus(id: string, status: 'active' | 'inactive', req: Request): Promise<AgencyDto> {
    const current = await agencyRepository.findById(id)
    if (!current) throw new NotFoundError('Agency not found')
    const row = await agencyRepository.update(id, { status })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'agency', id, { status })
    return mapAgency(row)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await agencyRepository.findById(id)
    if (!current) throw new NotFoundError('Agency not found')
    await agencyRepository.softDelete(id)
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'agency', id)
  }
}

export const agencyService = new AgencyService()
