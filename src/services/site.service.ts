import type { Request } from 'express'
import type { Prisma, Site } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import { invalidateLookupsCache } from './common/cache/index.js'
import type { CreateSiteBody, ListSitesQuery, UpdateSiteBody } from '../validators/site.validator.js'

export interface SiteDto {
  id: string
  name: string
  parentSiteId: string | null
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

function mapSite(row: Site): SiteDto {
  return {
    id: row.id,
    name: row.name,
    parentSiteId: row.parentSiteId,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Main sites only (same scope as the Site Excel import). */
const mainSiteWhere = { deletedAt: null, parentSiteId: null } satisfies Prisma.SiteWhereInput

async function findLiveSite(id: string): Promise<Site> {
  const row = await prisma.site.findFirst({ where: { id, deletedAt: null } })
  if (!row) throw new NotFoundError('Site not found')
  return row
}

async function assertUniqueName(name: string, exceptId?: string) {
  const dup = await prisma.site.findFirst({
    where: {
      ...mainSiteWhere,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  })
  if (dup) throw new ConflictError('A site with this name already exists')
}

export class SiteService {
  async list(query: ListSitesQuery) {
    const where: Prisma.SiteWhereInput = {
      ...mainSiteWhere,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    }
    const [rows, total] = await Promise.all([
      prisma.site.findMany({
        where,
        orderBy: { [query.sortBy]: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.site.count({ where }),
    ])
    return paginatedResult(rows.map(mapSite), query.page, query.limit, total)
  }

  async getById(id: string): Promise<SiteDto> {
    return mapSite(await findLiveSite(id))
  }

  async create(body: CreateSiteBody, req: Request): Promise<SiteDto> {
    const name = body.name.trim()
    await assertUniqueName(name)
    const row = await prisma.site.create({ data: { name, status: body.status ?? 'active' } })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'site', row.id)
    await invalidateLookupsCache()
    return mapSite(row)
  }

  async update(id: string, body: UpdateSiteBody, req: Request): Promise<SiteDto> {
    await findLiveSite(id)
    const name = body.name?.trim()
    if (name) await assertUniqueName(name, id)
    const row = await prisma.site.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'site', id)
    await invalidateLookupsCache()
    return mapSite(row)
  }

  async setStatus(id: string, status: 'active' | 'inactive', req: Request): Promise<SiteDto> {
    await findLiveSite(id)
    const row = await prisma.site.update({ where: { id }, data: { status } })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'site', id, { status })
    await invalidateLookupsCache()
    return mapSite(row)
  }

  async remove(id: string, req: Request): Promise<void> {
    await findLiveSite(id)
    const [cashRefs, bankRefs, secondaryRefs, childRefs] = await Promise.all([
      prisma.cashEntry.count({ where: { deletedAt: null, siteId: id } }),
      prisma.bankEntry.count({ where: { deletedAt: null, siteId: id } }),
      prisma.secondarySite.count({ where: { deletedAt: null, siteId: id } }),
      prisma.site.count({ where: { deletedAt: null, parentSiteId: id } }),
    ])
    if (cashRefs > 0 || bankRefs > 0) {
      throw new ConflictError('Site is referenced by register entries and cannot be deleted')
    }
    if (secondaryRefs > 0 || childRefs > 0) {
      throw new ConflictError('Site has secondary sites linked to it; remove them first')
    }
    await prisma.site.update({ where: { id }, data: { deletedAt: new Date() } })
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'site', id)
    await invalidateLookupsCache()
  }
}

export const siteService = new SiteService()
