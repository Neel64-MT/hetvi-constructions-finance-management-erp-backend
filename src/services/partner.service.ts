import type { Partner } from '@prisma/client'
import type { Request } from 'express'
import { AuditAction } from '../enums/auditAction.enum.js'
import { partnerRepository } from '../repositories/partner.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import type { CreatePartnerBody, ListPartnersQuery, UpdatePartnerBody } from '../validators/partner.validator.js'

export interface PartnerDto {
  id: string
  name: string
  contactPerson: string | null
  mobile: string | null
  email: string | null
  gstNumber: string | null
  panNumber: string | null
  address: string | null
  city: string | null
  state: string | null
  pincode: string | null
  notes: string | null
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

function mapPartner(row: Partner): PartnerDto {
  return {
    id: row.id,
    name: row.name,
    contactPerson: row.contactPerson,
    mobile: row.mobile,
    email: row.email,
    gstNumber: row.gstNumber,
    panNumber: row.panNumber,
    address: row.address,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    notes: row.notes,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function buildWhere(query: ListPartnersQuery) {
  const search = query.search?.trim()
  return {
    ...(query.status ? { status: query.status } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { contactPerson: { contains: search, mode: 'insensitive' as const } },
            { mobile: { contains: search, mode: 'insensitive' as const } },
            { email: { contains: search, mode: 'insensitive' as const } },
            { city: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  }
}

export class PartnerService {
  async list(query: ListPartnersQuery) {
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await partnerRepository.list(buildWhere(query), skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapPartner), query.page, query.limit, total)
  }

  async getById(id: string): Promise<PartnerDto> {
    const row = await partnerRepository.findById(id)
    if (!row) throw new NotFoundError('Partner not found')
    return mapPartner(row)
  }

  async create(body: CreatePartnerBody, req: Request): Promise<PartnerDto> {
    const name = body.name.trim()
    const dup = await partnerRepository.findByNameInsensitive(name)
    if (dup) throw new ConflictError('A partner with this name already exists')

    const row = await partnerRepository.create({
      name,
      contactPerson: body.contactPerson?.trim() || null,
      mobile: body.mobile?.trim() || null,
      email: body.email ?? null,
      gstNumber: body.gstNumber ?? null,
      panNumber: body.panNumber ?? null,
      address: body.address?.trim() || null,
      city: body.city?.trim() || null,
      state: body.state?.trim() || null,
      pincode: body.pincode?.trim() || null,
      notes: body.notes?.trim() || null,
      status: body.status ?? 'active',
    })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'partner', row.id)
    return mapPartner(row)
  }

  async update(id: string, body: UpdatePartnerBody, req: Request): Promise<PartnerDto> {
    const current = await partnerRepository.findById(id)
    if (!current) throw new NotFoundError('Partner not found')

    if (body.name) {
      const dup = await partnerRepository.findByNameInsensitive(body.name)
      if (dup && dup.id !== id) throw new ConflictError('A partner with this name already exists')
    }

    const row = await partnerRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.contactPerson !== undefined ? { contactPerson: body.contactPerson?.trim() || null } : {}),
      ...(body.mobile !== undefined ? { mobile: body.mobile?.trim() || null } : {}),
      ...(body.email !== undefined ? { email: body.email || null } : {}),
      ...(body.gstNumber !== undefined ? { gstNumber: body.gstNumber || null } : {}),
      ...(body.panNumber !== undefined ? { panNumber: body.panNumber || null } : {}),
      ...(body.address !== undefined ? { address: body.address?.trim() || null } : {}),
      ...(body.city !== undefined ? { city: body.city?.trim() || null } : {}),
      ...(body.state !== undefined ? { state: body.state?.trim() || null } : {}),
      ...(body.pincode !== undefined ? { pincode: body.pincode?.trim() || null } : {}),
      ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'partner', id)
    return mapPartner(row)
  }

  async setStatus(id: string, status: 'active' | 'inactive', req: Request): Promise<PartnerDto> {
    const current = await partnerRepository.findById(id)
    if (!current) throw new NotFoundError('Partner not found')
    const row = await partnerRepository.update(id, { status })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'partner', id, { status })
    return mapPartner(row)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await partnerRepository.findById(id)
    if (!current) throw new NotFoundError('Partner not found')
    await partnerRepository.softDelete(id)
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'partner', id)
  }
}

export const partnerService = new PartnerService()
