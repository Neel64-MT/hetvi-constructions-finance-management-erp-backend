import type { Request } from 'express'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { secondarySiteRepository, type SecondarySiteWithSite } from '../repositories/secondarySite.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import { invalidateLookupsCache } from './common/cache/index.js'
import type {
  CreateSecondarySiteBody,
  ListSecondarySitesQuery,
  UpdateSecondarySiteBody,
} from '../validators/secondarySite.validator.js'

export interface SecondarySiteDto {
  id: string
  name: string
  siteId: string
  siteName?: string
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

function mapSecondarySite(row: SecondarySiteWithSite): SecondarySiteDto {
  return {
    id: row.id,
    name: row.name,
    siteId: row.siteId,
    siteName: row.site?.name,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

async function assertMainSite(siteId: string) {
  const site = await prisma.site.findFirst({
    where: { id: siteId, deletedAt: null, status: 'active' },
  })
  if (!site) throw new NotFoundError('Main site not found')
}

export class SecondarySiteService {
  private listWhere(query: ListSecondarySitesQuery) {
    return {
      ...(query.status ? { status: query.status } : {}),
      ...(query.siteId ? { siteId: query.siteId } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}),
    }
  }

  async list(query: ListSecondarySitesQuery) {
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await secondarySiteRepository.list(
      this.listWhere(query),
      skip,
      query.limit,
      orderBy,
    )
    return paginatedResult(rows.map(mapSecondarySite), query.page, query.limit, total)
  }

  async getById(id: string): Promise<SecondarySiteDto> {
    const row = await secondarySiteRepository.findById(id)
    if (!row) throw new NotFoundError('Secondary site not found')
    return mapSecondarySite(row)
  }

  async create(body: CreateSecondarySiteBody, req: Request): Promise<SecondarySiteDto> {
    const name = body.name.trim()
    await assertMainSite(body.siteId)
    const dup = await secondarySiteRepository.findBySiteAndName(body.siteId, name)
    if (dup) throw new ConflictError('A secondary site with this name already exists under the main site')
    const row = await secondarySiteRepository.create({
      name,
      site: { connect: { id: body.siteId } },
      status: body.status ?? 'active',
    })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'secondary_site', row.id)
    await invalidateLookupsCache()
    const full = await secondarySiteRepository.findById(row.id)
    return mapSecondarySite(full!)
  }

  async update(id: string, body: UpdateSecondarySiteBody, req: Request): Promise<SecondarySiteDto> {
    const current = await secondarySiteRepository.findById(id)
    if (!current) throw new NotFoundError('Secondary site not found')
    const siteId = body.siteId ?? current.siteId
    if (body.siteId) await assertMainSite(body.siteId)
    if (body.name) {
      const dup = await secondarySiteRepository.findBySiteAndName(siteId, body.name)
      if (dup && dup.id !== id) {
        throw new ConflictError('A secondary site with this name already exists under the main site')
      }
    }
    await secondarySiteRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.siteId !== undefined ? { site: { connect: { id: body.siteId } } } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'secondary_site', id)
    await invalidateLookupsCache()
    return this.getById(id)
  }

  async setStatus(id: string, status: 'active' | 'inactive', req: Request): Promise<SecondarySiteDto> {
    const current = await secondarySiteRepository.findById(id)
    if (!current) throw new NotFoundError('Secondary site not found')
    await secondarySiteRepository.update(id, { status })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'secondary_site', id, { status })
    await invalidateLookupsCache()
    return this.getById(id)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await secondarySiteRepository.findById(id)
    if (!current) throw new NotFoundError('Secondary site not found')
    const cashRefs = await secondarySiteRepository.countCashEntryRefs(id)
    const bankRefs = await secondarySiteRepository.countBankEntryRefs(id)
    if (cashRefs > 0 || bankRefs > 0) {
      throw new ConflictError('Secondary site is referenced by register entries and cannot be deleted')
    }
    await secondarySiteRepository.softDelete(id)
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'secondary_site', id)
    await invalidateLookupsCache()
  }
}

export const secondarySiteService = new SecondarySiteService()
