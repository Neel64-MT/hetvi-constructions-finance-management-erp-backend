import type { Prisma } from '@prisma/client'
import type { Request } from 'express'
import { prisma } from '../../config/database.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import {
  excelSheetRepository,
  type SpreadsheetSummaryRow,
} from '../../repositories/excelSheet.repository.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import { ConflictError, NotFoundError } from '../../shared/exceptions/AppError.js'
import { paginatedResult } from '../../shared/utils/index.js'
import type {
  CreateSpreadsheetBody,
  ListSpreadsheetsQuery,
  RenameSpreadsheetBody,
} from '../../validators/excelSheet.validator.js'
import { logActivity } from '../common/activity/activityLog.service.js'
import { currentUserId, spreadsheetAccessService } from './access.service.js'
import { SPREADSHEET_LIMITS as L } from './limits.js'
import { toSheetDto } from './mappers.js'

export function mapSummary(r: SpreadsheetSummaryRow) {
  return {
    id: r.spreadsheet.id,
    name: r.spreadsheet.name,
    role: r.role,
    owner: r.spreadsheet.owner,
    sheetCount: r.spreadsheet._count.sheets,
    version: r.spreadsheet.version,
    lastOpenedAt: r.lastOpenedAt?.toISOString() ?? null,
    createdAt: r.spreadsheet.createdAt.toISOString(),
    updatedAt: r.spreadsheet.updatedAt.toISOString(),
  }
}

export class SpreadsheetService {
  async list(req: Request, query: ListSpreadsheetsQuery) {
    const userId = currentUserId(req)
    const where: Prisma.SpreadsheetAccessWhereInput = { userId }
    if (query.scope === 'owned') where.role = 'owner'
    if (query.scope === 'shared') where.role = { not: 'owner' }
    if (query.scope === 'recent') where.lastOpenedAt = { not: null }
    if (query.search) where.spreadsheet = { name: { contains: query.search, mode: 'insensitive' } }

    const dir = query.sortOrder
    const sortBy = query.scope === 'recent' ? 'lastOpenedAt' : query.sortBy
    const orderBy: Prisma.SpreadsheetAccessOrderByWithRelationInput[] =
      sortBy === 'lastOpenedAt'
        ? [{ lastOpenedAt: { sort: dir, nulls: 'last' } }]
        : [{ spreadsheet: { [sortBy]: dir } }]
    orderBy.push({ spreadsheetId: 'asc' })

    const skip = (query.page - 1) * query.limit
    const [rows, total] = await excelSheetRepository.listForUser(where, skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapSummary), query.page, query.limit, total)
  }

  async create(req: Request, body: CreateSpreadsheetBody) {
    const userId = currentUserId(req)
    const id = await prisma.$transaction(async (tx) => {
      const s = await excelSheetRepository.createSpreadsheet(tx, { name: body.name, ownerId: userId })
      await tx.spreadsheetSheet.create({
        data: {
          spreadsheetId: s.id,
          name: 'Sheet1',
          position: 0,
          rowCount: L.DEFAULT_ROWS,
          columnCount: L.DEFAULT_COLS,
        },
      })
      return s.id
    })
    await logCommonAudit(req, AuditAction.SPREADSHEETS_CREATE, 'spreadsheet', id, { name: body.name })
    await logActivity({
      req,
      category: 'user',
      action: AuditAction.SPREADSHEETS_CREATE,
      module: 'spreadsheets',
      resourceType: 'spreadsheet',
      resourceId: id,
      message: `Created spreadsheet "${body.name}"`,
    })
    return this.get(req, id, false)
  }

  /** Spreadsheet metadata + sheets + caller role. Marks it as recently opened. */
  async get(req: Request, id: string, touch = true) {
    const ctx = await spreadsheetAccessService.require(req, id, 'viewer')
    const [summary, sheets] = await Promise.all([
      excelSheetRepository.findSummary(id, ctx.userId),
      excelSheetRepository.listSheets(id),
    ])
    if (!summary) throw new NotFoundError('Spreadsheet not found')
    if (touch) {
      const t = await excelSheetRepository.touchOpened(id, ctx.userId)
      summary.lastOpenedAt = t.lastOpenedAt
    }
    return { ...mapSummary(summary), sheets: sheets.map(toSheetDto) }
  }

  async rename(req: Request, id: string, body: RenameSpreadsheetBody) {
    const ctx = await spreadsheetAccessService.require(req, id, 'owner')
    const ok = await excelSheetRepository.renameIfVersion(id, body.name, body.version)
    if (!ok) {
      const current = await excelSheetRepository.findAccess(id, ctx.userId)
      throw new ConflictError('This spreadsheet was changed by another user. Reload and try again.', {
        reason: 'VERSION_CONFLICT',
        version: current?.spreadsheet.version,
        name: current?.spreadsheet.name,
      })
    }
    await logCommonAudit(
      req,
      AuditAction.SPREADSHEETS_RENAME,
      'spreadsheet',
      id,
      undefined,
      { name: ctx.spreadsheet.name },
      { name: body.name },
    )
    const summary = await excelSheetRepository.findSummary(id, ctx.userId)
    if (!summary) throw new NotFoundError('Spreadsheet not found')
    return mapSummary(summary)
  }

  async remove(req: Request, id: string): Promise<void> {
    const ctx = await spreadsheetAccessService.require(req, id, 'owner')
    await excelSheetRepository.softDelete(id)
    await logCommonAudit(req, AuditAction.SPREADSHEETS_DELETE, 'spreadsheet', id, { name: ctx.spreadsheet.name })
    await logActivity({
      req,
      category: 'user',
      action: AuditAction.SPREADSHEETS_DELETE,
      module: 'spreadsheets',
      resourceType: 'spreadsheet',
      resourceId: id,
      message: `Deleted spreadsheet "${ctx.spreadsheet.name}"`,
    })
  }
}

export const spreadsheetService = new SpreadsheetService()
