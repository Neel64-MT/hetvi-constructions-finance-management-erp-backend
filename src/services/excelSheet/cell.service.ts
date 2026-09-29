import type { Request } from 'express'
import { prisma } from '../../config/database.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { spreadsheetCellRepository as cellRepo } from '../../repositories/spreadsheetCell.repository.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../../shared/exceptions/AppError.js'
import { toA1, type CellRange } from '../../shared/spreadsheet/address.js'
import { readRules, ruleAccepts, ruleAt, type DropdownRule } from '../../shared/spreadsheet/sheetRules.js'
import type { BulkUpdateCellsBody, ClearCellsBody } from '../../validators/excelSheet.validator.js'
import { spreadsheetAccessService } from './access.service.js'
import { assertStructureVersion, CELL_OP_TYPES, findReplay, recordBatch } from './changeBatch.js'
import { SPREADSHEET_LIMITS as L } from './limits.js'
import { emptyCellDto, isEmptyCell, normalizeFormat, toCellDto, valueToColumns } from './mappers.js'
import type { BatchResult, CellColumns, CellDto, CellWrite } from './types.js'

const key = (row: number, col: number) => `${row}:${col}`

/** Rejects literal values that are not in the list of a strict dropdown covering the cell. */
export function assertDropdownValues(rules: DropdownRule[], changes: BulkUpdateCellsBody['changes']): void {
  const strict = rules.filter((r) => r.strict)
  if (strict.length === 0) return
  const rejected = changes.filter((c) => {
    if (!c.value) return false
    const rule = ruleAt(strict, c.row, c.col)
    return !!rule && !ruleAccepts(rule, c.value)
  })
  if (rejected.length > 0) {
    throw new ValidationAppError(
      rejected.length === 1
        ? `${toA1(rejected[0].row, rejected[0].col)} only accepts a value from its dropdown list`
        : `${rejected.length} cells only accept values from their dropdown lists`,
      rejected.slice(0, 20).map((c) => ({ field: toA1(c.row, c.col), message: 'Choose a value from the dropdown list' })),
    )
  }
}

export class CellService {
  async readRange(req: Request, spreadsheetId: string, sheetId: string, range: CellRange) {
    const { sheet } = await spreadsheetAccessService.requireSheet(req, spreadsheetId, sheetId, 'viewer')
    const cells = await cellRepo.readRange(sheetId, range)
    return {
      range,
      revision: sheet.revision,
      structureVersion: sheet.structureVersion,
      rowCount: sheet.rowCount,
      columnCount: sheet.columnCount,
      cells: cells.map(toCellDto),
    }
  }

  /**
   * Applies a batch of cell edits atomically. Each change carries the version the
   * client last saw; if any cell moved on, the whole batch is rejected (409) with the
   * server's current values so nothing is overwritten silently.
   */
  async bulkUpdate(req: Request, spreadsheetId: string, sheetId: string, body: BulkUpdateCellsBody) {
    const ctx = await spreadsheetAccessService.requireSheet(req, spreadsheetId, sheetId, 'editor')
    const deduped = new Map<string, BulkUpdateCellsBody['changes'][number]>()
    for (const c of body.changes) deduped.set(key(c.row, c.col), c)
    const changes = [...deduped.values()]

    const result = await prisma.$transaction(
      async (tx) => {
        const sheet = await cellRepo.lockSheet(tx, sheetId)
        if (!sheet) throw new NotFoundError('Sheet not found')
        const replay = await findReplay<BatchResult>(tx, sheetId, body.clientBatchId)
        if (replay) return replay
        assertStructureVersion(sheet, body.structureVersion)

        const current = await cellRepo.findMany(tx, sheetId, changes)
        const conflicts = changes.filter((c) => (current.get(key(c.row, c.col))?.version ?? 0) !== c.baseVersion)
        if (conflicts.length > 0) {
          throw new ConflictError('Some cells were changed by another user.', {
            reason: 'CELL_CONFLICT',
            revision: sheet.revision,
            structureVersion: sheet.structureVersion,
            cells: conflicts.map((c) => {
              const cur = current.get(key(c.row, c.col))
              return cur ? toCellDto(cur) : emptyCellDto(c.row, c.col)
            }),
          })
        }
        assertDropdownValues(readRules(sheet.validations), changes)

        const revision = sheet.revision + 1
        const upserts: CellWrite[] = []
        const deletes: { row: number; col: number }[] = []
        const versions: BatchResult['cells'] = []
        let maxRow = 0
        let maxCol = 0
        for (const c of changes) {
          const cur = current.get(key(c.row, c.col))
          const valueCols: Omit<CellColumns, 'format'> =
            c.value === undefined
              ? {
                  valueType: cur?.valueType ?? null,
                  textValue: cur?.textValue ?? null,
                  numberValue: cur?.numberValue ?? null,
                  boolValue: cur?.boolValue ?? null,
                  dateValue: cur?.dateValue ?? null,
                  formula: cur?.formula ?? null,
                }
              : valueToColumns(c.value)
          const format = c.format === undefined ? (cur?.format ?? null) : normalizeFormat(c.format)
          const next: CellColumns = { ...valueCols, format }
          if (isEmptyCell(next)) {
            if (cur) deletes.push({ row: c.row, col: c.col })
            versions.push({ row: c.row, col: c.col, version: 0 })
          } else {
            upserts.push({ rowIndex: c.row, colIndex: c.col, ...next })
            versions.push({ row: c.row, col: c.col, version: revision })
          }
          if (c.row > maxRow) maxRow = c.row
          if (c.col > maxCol) maxCol = c.col
        }

        await cellRepo.upsertMany(tx, sheetId, upserts, revision, ctx.userId)
        await cellRepo.deleteMany(tx, sheetId, deletes)
        const rowCount = Math.min(L.MAX_ROWS, Math.max(sheet.rowCount, maxRow + 1))
        const columnCount = Math.min(L.MAX_COLS, Math.max(sheet.columnCount, maxCol + 1))
        await tx.spreadsheetSheet.update({ where: { id: sheetId }, data: { revision, rowCount, columnCount } })

        const out: BatchResult = {
          revision,
          structureVersion: sheet.structureVersion,
          rowCount,
          columnCount,
          cells: versions,
        }
        await recordBatch(tx, {
          sheetId,
          userId: ctx.userId,
          clientBatchId: body.clientBatchId,
          revision,
          opType: 'cells',
          cells: changes.map((c) => [c.row, c.col]),
          result: out,
        })
        return out
      },
      { timeout: 30_000 },
    )

    if (!result.replayed) {
      await logCommonAudit(req, AuditAction.SPREADSHEETS_DATA_CHANGE, 'spreadsheet', spreadsheetId, {
        sheetId,
        revision: result.revision,
        cellCount: changes.length,
      })
    }
    return result
  }

  async clear(req: Request, spreadsheetId: string, sheetId: string, body: ClearCellsBody) {
    const ctx = await spreadsheetAccessService.requireSheet(req, spreadsheetId, sheetId, 'editor')
    let changedCount = 0
    const result = await prisma.$transaction(
      async (tx) => {
        const sheet = await cellRepo.lockSheet(tx, sheetId)
        if (!sheet) throw new NotFoundError('Sheet not found')
        const replay = await findReplay<BatchResult>(tx, sheetId, body.clientBatchId)
        if (replay) return replay
        assertStructureVersion(sheet, body.structureVersion)

        const revision = sheet.revision + 1
        const { deleted, updated } = await cellRepo.clearRange(
          tx,
          sheetId,
          body.range,
          body.clearFormat,
          revision,
          ctx.userId,
        )
        changedCount = deleted.length + updated.length
        const base = {
          structureVersion: sheet.structureVersion,
          rowCount: sheet.rowCount,
          columnCount: sheet.columnCount,
        }
        if (changedCount === 0) return { ...base, revision: sheet.revision, cells: [] } satisfies BatchResult

        await tx.spreadsheetSheet.update({ where: { id: sheetId }, data: { revision } })
        const tooMany = changedCount > L.CHANGES_MAX_CELLS
        const out: BatchResult = {
          ...base,
          revision,
          cells: tooMany
            ? []
            : [
                ...deleted.map((c) => ({ ...c, version: 0 })),
                ...updated.map((c) => ({ ...c, version: revision })),
              ],
          ...(tooMany ? { resync: true } : {}),
        }
        await recordBatch(tx, {
          sheetId,
          userId: ctx.userId,
          clientBatchId: body.clientBatchId,
          revision,
          opType: tooMany ? 'resync' : 'clear',
          cells: tooMany ? [] : [...deleted, ...updated].map((c) => [c.row, c.col]),
          result: out,
        })
        return out
      },
      { timeout: 60_000 },
    )
    if (!result.replayed && changedCount > 0) {
      await logCommonAudit(req, AuditAction.SPREADSHEETS_DATA_CHANGE, 'spreadsheet', spreadsheetId, {
        sheetId,
        revision: result.revision,
        cleared: body.range,
        cellCount: changedCount,
      })
    }
    return result
  }

  /** Cells changed after `sinceRevision`, or `resync: true` when the client should reload its viewport. */
  async changes(req: Request, spreadsheetId: string, sheetId: string, sinceRevision: number) {
    const { sheet } = await spreadsheetAccessService.requireSheet(req, spreadsheetId, sheetId, 'viewer')
    const base = {
      revision: sheet.revision,
      structureVersion: sheet.structureVersion,
      version: sheet.version,
      rowCount: sheet.rowCount,
      columnCount: sheet.columnCount,
    }
    const resync = { ...base, cells: [] as CellDto[], resync: true }
    if (sinceRevision >= sheet.revision) return { ...base, cells: [] as CellDto[], resync: false }
    if (sheet.revision - sinceRevision > L.CHANGES_MAX_REVISIONS) return resync

    const batches = await prisma.spreadsheetChangeBatch.findMany({
      where: { sheetId, revision: { gt: sinceRevision, lte: sheet.revision } },
      select: { revision: true, opType: true, cells: true },
      orderBy: { revision: 'asc' },
    })
    if (batches.length !== sheet.revision - sinceRevision) return resync
    const coords = new Map<string, { row: number; col: number }>()
    for (const b of batches) {
      if (!CELL_OP_TYPES.has(b.opType)) return resync
      for (const [row, col] of b.cells as [number, number][]) coords.set(key(row, col), { row, col })
      if (coords.size > L.CHANGES_MAX_CELLS) return resync
    }
    const list = [...coords.values()]
    const current = await cellRepo.findMany(prisma, sheetId, list)
    const cells = list.map((c) => {
      const cur = current.get(key(c.row, c.col))
      return cur ? toCellDto(cur) : emptyCellDto(c.row, c.col)
    })
    return { ...base, cells, resync: false }
  }
}

export const cellService = new CellService()
