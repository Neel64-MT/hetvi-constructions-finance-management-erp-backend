import { Prisma, type SpreadsheetSheet } from '@prisma/client'
import type { Request } from 'express'
import { prisma } from '../../config/database.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { excelSheetRepository } from '../../repositories/excelSheet.repository.js'
import { spreadsheetCellRepository } from '../../repositories/spreadsheetCell.repository.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../../shared/exceptions/AppError.js'
import { rangeToA1, type CellRange } from '../../shared/spreadsheet/address.js'
import { columnIsFiltered, readFilter, readMerges, type SheetFilter } from '../../shared/spreadsheet/sheetRules.js'
import type { CreateSheetBody, UpdateSheetBody } from '../../validators/excelSheet.validator.js'
import { spreadsheetAccessService } from './access.service.js'
import { SPREADSHEET_LIMITS as L } from './limits.js'
import { toSheetDto } from './mappers.js'

/** Picks `base`, or `base (2)`, `base (3)`… so that it is unique (case-insensitive) and ≤ 31 chars. */
export function uniqueSheetName(base: string, taken: Set<string>): string {
  const trimmed = base.slice(0, L.MAX_SHEET_NAME)
  if (!taken.has(trimmed.toLowerCase())) return trimmed
  for (let n = 2; n < 10_000; n++) {
    const suffix = ` (${n})`
    const candidate = `${base.slice(0, L.MAX_SHEET_NAME - suffix.length)}${suffix}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  throw new ConflictError('Could not generate a unique sheet name')
}

function nextDefaultName(taken: Set<string>): string {
  for (let n = 1; n < 10_000; n++) {
    const name = `Sheet${n}`
    if (!taken.has(name.toLowerCase())) return name
  }
  throw new ConflictError('Could not generate a unique sheet name')
}

/** Merges, dropdown rules and the filter must fit the sheet, and merges may not straddle frozen panes. */
export function assertSheetRules(
  sheet: Pick<SpreadsheetSheet, 'rowCount' | 'columnCount' | 'frozenRows' | 'frozenCols' | 'merges'>,
  body: Pick<UpdateSheetBody, 'merges' | 'validations' | 'frozenRows' | 'frozenCols' | 'filter'>,
): void {
  const outside = (r: CellRange) => r.r2 >= sheet.rowCount || r.c2 >= sheet.columnCount
  if (body.filter && outside(body.filter.range)) {
    throw new ValidationAppError('The filter range is outside the sheet', [{ field: 'filter', message: 'Range is outside the sheet' }])
  }
  if (body.merges?.some(outside)) {
    throw new ValidationAppError('A merged range is outside the sheet', [{ field: 'merges', message: 'Range is outside the sheet' }])
  }
  if (body.validations?.some((v) => outside(v.range))) {
    throw new ValidationAppError('A dropdown range is outside the sheet', [
      { field: 'validations', message: 'Range is outside the sheet' },
    ])
  }
  const merges = body.merges ?? readMerges(sheet.merges)
  const fr = body.frozenRows ?? sheet.frozenRows
  const fc = body.frozenCols ?? sheet.frozenCols
  const straddles = (m: CellRange) => (fr > 0 && m.r1 < fr && m.r2 >= fr) || (fc > 0 && m.c1 < fc && m.c2 >= fc)
  if (merges.some(straddles)) {
    const field = body.merges !== undefined ? 'merges' : body.frozenRows !== undefined ? 'frozenRows' : 'frozenCols'
    throw new ValidationAppError('Merged cells cannot span frozen and unfrozen rows or columns', [
      { field, message: 'Unmerge the cells or change the frozen rows/columns first' },
    ])
  }
}

async function renumberPositions(tx: Prisma.TransactionClient, orderedIds: string[]) {
  if (orderedIds.length === 0) return
  await tx.$executeRaw`
    UPDATE spreadsheet_sheets s SET position = t.pos - 1
    FROM unnest(${orderedIds}::uuid[]) WITH ORDINALITY AS t(id, pos)
    WHERE s.id = t.id`
}

export class SheetService {
  async create(req: Request, spreadsheetId: string, body: CreateSheetBody) {
    await spreadsheetAccessService.require(req, spreadsheetId, 'editor')
    const sheet = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM spreadsheets WHERE id = ${spreadsheetId}::uuid FOR UPDATE`
      const existing = await excelSheetRepository.sheetNamesLower(spreadsheetId, tx)
      if (existing.length >= L.MAX_SHEETS) {
        throw new ValidationAppError(`A spreadsheet can have at most ${L.MAX_SHEETS} sheets`, [
          { field: 'name', message: 'Sheet limit reached' },
        ])
      }
      const taken = new Set(existing.map((s) => s.lower))
      if (body.name && taken.has(body.name.toLowerCase())) {
        throw new ConflictError('A sheet with this name already exists', { reason: 'DUPLICATE_NAME' })
      }
      const name = body.name ?? nextDefaultName(taken)
      const created = await tx.spreadsheetSheet.create({
        data: {
          spreadsheetId,
          name,
          position: existing.length,
          rowCount: L.DEFAULT_ROWS,
          columnCount: L.DEFAULT_COLS,
        },
      })
      await excelSheetRepository.touchSpreadsheet(spreadsheetId, tx)
      return created
    })
    await logCommonAudit(req, AuditAction.SPREADSHEETS_SHEET_CREATE, 'spreadsheet', spreadsheetId, {
      sheetId: sheet.id,
      name: sheet.name,
    })
    return toSheetDto(sheet)
  }

  async update(req: Request, spreadsheetId: string, sheetId: string, body: UpdateSheetBody) {
    const { sheet } = await spreadsheetAccessService.requireSheet(req, spreadsheetId, sheetId, 'editor')
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM spreadsheets WHERE id = ${spreadsheetId}::uuid FOR UPDATE`
      if (body.name && body.name.toLowerCase() !== sheet.name.toLowerCase()) {
        const names = await excelSheetRepository.sheetNamesLower(spreadsheetId, tx)
        if (names.some((n) => n.id !== sheetId && n.lower === body.name!.toLowerCase())) {
          throw new ConflictError('A sheet with this name already exists', { reason: 'DUPLICATE_NAME' })
        }
      }
      if (
        body.merges !== undefined ||
        body.validations !== undefined ||
        body.filter ||
        body.frozenRows !== undefined ||
        body.frozenCols !== undefined
      ) {
        const current = await excelSheetRepository.findSheet(spreadsheetId, sheetId, tx)
        if (current) assertSheetRules(current, body)
      }
      const data: Prisma.SpreadsheetSheetUpdateManyMutationInput = { version: { increment: 1 } }
      if (body.name !== undefined) data.name = body.name
      if (body.columnWidths !== undefined) data.columnWidths = body.columnWidths
      if (body.rowHeights !== undefined) data.rowHeights = body.rowHeights
      if (body.frozenRows !== undefined) data.frozenRows = body.frozenRows
      if (body.frozenCols !== undefined) data.frozenCols = body.frozenCols
      if (body.merges !== undefined) data.merges = body.merges
      if (body.validations !== undefined) data.validations = body.validations
      if (body.filter !== undefined) data.filter = body.filter ?? Prisma.JsonNull
      const res = await tx.spreadsheetSheet.updateMany({ where: { id: sheetId, version: body.version }, data })
      if (res.count !== 1) {
        const current = await excelSheetRepository.findSheet(spreadsheetId, sheetId, tx)
        throw new ConflictError('This sheet was changed by another user. Reload and try again.', {
          reason: 'VERSION_CONFLICT',
          sheet: current ? toSheetDto(current) : null,
        })
      }
      if (body.position !== undefined && body.position !== sheet.position) {
        const ids = (await excelSheetRepository.listSheets(spreadsheetId, tx)).map((s) => s.id).filter((id) => id !== sheetId)
        ids.splice(Math.min(body.position, ids.length), 0, sheetId)
        await renumberPositions(tx, ids)
      }
      await excelSheetRepository.touchSpreadsheet(spreadsheetId, tx)
      return excelSheetRepository.findSheet(spreadsheetId, sheetId, tx)
    })
    if (!updated) throw new NotFoundError('Sheet not found')
    if (body.name !== undefined || body.position !== undefined) {
      await logCommonAudit(
        req,
        AuditAction.SPREADSHEETS_SHEET_UPDATE,
        'spreadsheet',
        spreadsheetId,
        { sheetId },
        { name: sheet.name, position: sheet.position },
        { name: updated.name, position: updated.position },
      )
    }
    if (body.merges !== undefined || body.validations !== undefined) {
      const before = toSheetDto(sheet)
      const after = toSheetDto(updated)
      await logCommonAudit(
        req,
        AuditAction.SPREADSHEETS_SHEET_UPDATE,
        'spreadsheet',
        spreadsheetId,
        { sheetId, change: body.merges !== undefined ? 'merges' : 'dropdowns' },
        { mergeCount: before.merges.length, dropdownRuleCount: before.validations.length },
        { mergeCount: after.merges.length, dropdownRuleCount: after.validations.length },
      )
    }
    if (body.filter !== undefined) {
      const summary = (f: SheetFilter | null) =>
        f ? { range: rangeToA1(f.range), filteredColumns: f.columns.filter(columnIsFiltered).length } : null
      await logCommonAudit(
        req,
        AuditAction.SPREADSHEETS_SHEET_UPDATE,
        'spreadsheet',
        spreadsheetId,
        { sheetId, change: 'filter' },
        { filter: summary(readFilter(sheet.filter)) },
        { filter: summary(readFilter(updated.filter)) },
      )
    }
    return toSheetDto(updated)
  }

  async remove(req: Request, spreadsheetId: string, sheetId: string): Promise<void> {
    const { sheet } = await spreadsheetAccessService.requireSheet(req, spreadsheetId, sheetId, 'editor')
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM spreadsheets WHERE id = ${spreadsheetId}::uuid FOR UPDATE`
      const sheets = await excelSheetRepository.listSheets(spreadsheetId, tx)
      if (sheets.length <= 1) {
        throw new ValidationAppError('A spreadsheet must have at least one sheet', [
          { field: 'sheetId', message: 'Cannot delete the only sheet' },
        ])
      }
      await tx.spreadsheetSheet.delete({ where: { id: sheetId } })
      await renumberPositions(
        tx,
        sheets.filter((s) => s.id !== sheetId).map((s) => s.id),
      )
      await excelSheetRepository.touchSpreadsheet(spreadsheetId, tx)
    })
    await logCommonAudit(req, AuditAction.SPREADSHEETS_SHEET_DELETE, 'spreadsheet', spreadsheetId, {
      sheetId,
      name: sheet.name,
    })
  }

  async duplicate(req: Request, spreadsheetId: string, sheetId: string) {
    const { sheet } = await spreadsheetAccessService.requireSheet(req, spreadsheetId, sheetId, 'editor')
    const created = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM spreadsheets WHERE id = ${spreadsheetId}::uuid FOR UPDATE`
        const sheets = await excelSheetRepository.listSheets(spreadsheetId, tx)
        if (sheets.length >= L.MAX_SHEETS) {
          throw new ValidationAppError(`A spreadsheet can have at most ${L.MAX_SHEETS} sheets`, [
            { field: 'sheetId', message: 'Sheet limit reached' },
          ])
        }
        const taken = new Set(sheets.map((s) => s.name.toLowerCase()))
        const copy = await tx.spreadsheetSheet.create({
          data: {
            spreadsheetId,
            name: uniqueSheetName(`${sheet.name} copy`, taken),
            position: sheet.position + 1,
            rowCount: sheet.rowCount,
            columnCount: sheet.columnCount,
            frozenRows: sheet.frozenRows,
            frozenCols: sheet.frozenCols,
            columnWidths: sheet.columnWidths as Prisma.InputJsonValue,
            rowHeights: sheet.rowHeights as Prisma.InputJsonValue,
            merges: sheet.merges as Prisma.InputJsonValue,
            validations: sheet.validations as Prisma.InputJsonValue,
            filter: sheet.filter === null ? Prisma.JsonNull : (sheet.filter as Prisma.InputJsonValue),
            // Copied cells get version 1, so the sheet starts at revision 1 (cell.version <= revision).
            revision: 1,
          },
        })
        await spreadsheetCellRepository.copySheetCells(tx, sheetId, copy.id)
        const ordered = sheets.map((s) => s.id)
        ordered.splice(sheet.position + 1, 0, copy.id)
        await renumberPositions(tx, ordered)
        await excelSheetRepository.touchSpreadsheet(spreadsheetId, tx)
        return excelSheetRepository.findSheet(spreadsheetId, copy.id, tx)
      },
      { timeout: 60_000 },
    )
    if (!created) throw new NotFoundError('Sheet not found')
    await logCommonAudit(req, AuditAction.SPREADSHEETS_SHEET_DUPLICATE, 'spreadsheet', spreadsheetId, {
      sourceSheetId: sheetId,
      sheetId: created.id,
      name: created.name,
    })
    return toSheetDto(created)
  }
}

export const sheetService = new SheetService()
