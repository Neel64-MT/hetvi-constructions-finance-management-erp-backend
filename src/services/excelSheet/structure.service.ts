import { Prisma } from '@prisma/client'
import type { Request } from 'express'
import { prisma } from '../../config/database.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { excelSheetRepository } from '../../repositories/excelSheet.repository.js'
import { spreadsheetCellRepository as cellRepo } from '../../repositories/spreadsheetCell.repository.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import { NotFoundError, ValidationAppError } from '../../shared/exceptions/AppError.js'
import { shiftFormula, type StructuralChange } from '../../shared/spreadsheet/formula/refShift.js'
import { readFilter, readMerges, readRules, shiftFilter, shiftMerges, shiftRules } from '../../shared/spreadsheet/sheetRules.js'
import type { StructureBody } from '../../validators/excelSheet.validator.js'
import { spreadsheetAccessService } from './access.service.js'
import { assertStructureVersion, findReplay, recordBatch } from './changeBatch.js'
import { SPREADSHEET_LIMITS as L } from './limits.js'
import { toSheetDto } from './mappers.js'
import type { BatchResult, SheetDto } from './types.js'

export type StructureResult = BatchResult & { sheet: SheetDto }

/** Re-keys a sparse { index: size } map after an insert/delete. */
export function shiftSizeMap(map: unknown, change: StructuralChange): Record<string, number> {
  const out: Record<string, number> = {}
  if (!map || typeof map !== 'object') return out
  for (const [k, v] of Object.entries(map as Record<string, unknown>)) {
    const i = Number(k)
    if (!Number.isInteger(i) || typeof v !== 'number') continue
    if (change.kind === 'insert') {
      out[String(i >= change.index ? i + change.count : i)] = v
    } else if (i < change.index) {
      out[String(i)] = v
    } else if (i >= change.index + change.count) {
      out[String(i - change.count)] = v
    }
  }
  return out
}

export class StructureService {
  async apply(
    req: Request,
    spreadsheetId: string,
    sheetId: string,
    axis: 'row' | 'col',
    body: StructureBody,
  ): Promise<StructureResult> {
    const ctx = await spreadsheetAccessService.requireSheet(req, spreadsheetId, sheetId, 'editor')
    const change: StructuralChange = { axis, kind: body.op, index: body.index, count: body.count }
    const label = axis === 'row' ? 'rows' : 'columns'

    const result = await prisma.$transaction(
      async (tx) => {
        const sheet = await cellRepo.lockSheet(tx, sheetId)
        if (!sheet) throw new NotFoundError('Sheet not found')
        const replay = await findReplay<StructureResult>(tx, sheetId, body.clientBatchId)
        if (replay) return replay
        assertStructureVersion(sheet, body.structureVersion)

        const size = axis === 'row' ? sheet.rowCount : sheet.columnCount
        const max = axis === 'row' ? L.MAX_ROWS : L.MAX_COLS
        let newSize: number
        if (body.op === 'insert') {
          if (body.index > size) {
            throw new ValidationAppError('Insert position is outside the sheet', [
              { field: 'index', message: `Must be at most ${size}` },
            ])
          }
          if (size + body.count > max) {
            throw new ValidationAppError(`A sheet can have at most ${max} ${label}`, [
              { field: 'count', message: `Limit is ${max} ${label}` },
            ])
          }
          await cellRepo.shift(tx, sheetId, axis, body.index, body.count)
          newSize = size + body.count
        } else {
          if (body.index + body.count > size) {
            throw new ValidationAppError(`Cannot delete ${label} outside the sheet`, [
              { field: 'index', message: `The sheet has ${size} ${label}` },
            ])
          }
          if (body.count >= size) {
            throw new ValidationAppError(`A sheet must keep at least one ${axis === 'row' ? 'row' : 'column'}`, [
              { field: 'count', message: `Cannot delete all ${label}` },
            ])
          }
          await cellRepo.deleteBand(tx, sheetId, axis, body.index, body.count)
          await cellRepo.shift(tx, sheetId, axis, body.index + body.count, -body.count)
          newSize = size - body.count
        }

        const revision = sheet.revision + 1
        const formulas = await cellRepo.findFormulas(tx, sheetId)
        const rewrites = formulas
          .map((f) => ({ ...f, next: shiftFormula(f.formula, change) }))
          .filter((f) => f.next !== f.formula)
          .map((f) => ({ row: f.row, col: f.col, formula: f.next }))
        await cellRepo.updateFormulas(tx, sheetId, rewrites, revision, ctx.userId)

        const sizeKey = axis === 'row' ? 'rowHeights' : 'columnWidths'
        const filter = shiftFilter(readFilter(sheet.filter), change)
        const updated = await tx.spreadsheetSheet.update({
          where: { id: sheetId },
          data: {
            revision,
            structureVersion: { increment: 1 },
            // Merges/dropdown/filter ranges move too, so stale metadata saves must conflict.
            version: { increment: 1 },
            ...(axis === 'row' ? { rowCount: newSize } : { columnCount: newSize }),
            [sizeKey]: shiftSizeMap(axis === 'row' ? sheet.rowHeights : sheet.columnWidths, change),
            merges: shiftMerges(readMerges(sheet.merges), change) as unknown as Prisma.InputJsonValue,
            validations: shiftRules(readRules(sheet.validations), change) as unknown as Prisma.InputJsonValue,
            filter: filter ? (filter as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
          },
        })
        await excelSheetRepository.touchSpreadsheet(spreadsheetId, tx)
        const out: StructureResult = {
          revision,
          structureVersion: updated.structureVersion,
          rowCount: updated.rowCount,
          columnCount: updated.columnCount,
          cells: [],
          sheet: toSheetDto(updated),
        }
        await recordBatch(tx, {
          sheetId,
          userId: ctx.userId,
          clientBatchId: body.clientBatchId,
          revision,
          opType: `${label}.${body.op}`,
          cells: [],
          result: out,
        })
        return out
      },
      { timeout: 60_000 },
    )

    if (!result.replayed) {
      await logCommonAudit(req, AuditAction.SPREADSHEETS_STRUCTURE_CHANGE, 'spreadsheet', spreadsheetId, {
        sheetId,
        axis,
        op: body.op,
        index: body.index,
        count: body.count,
        revision: result.revision,
      })
    }
    return result
  }
}

export const structureService = new StructureService()
