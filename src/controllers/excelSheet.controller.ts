import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { spreadsheetAccessService } from '../services/excelSheet/access.service.js'
import { cellService } from '../services/excelSheet/cell.service.js'
import { spreadsheetExportService } from '../services/excelSheet/export.service.js'
import { spreadsheetImportService } from '../services/excelSheet/import.service.js'
import { sheetService } from '../services/excelSheet/sheet.service.js'
import { spreadsheetService } from '../services/excelSheet/spreadsheet.service.js'
import { structureService } from '../services/excelSheet/structure.service.js'
import type { CellRange } from '../shared/spreadsheet/address.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import type {
  AccessBody,
  BulkUpdateCellsBody,
  ChangesQuery,
  ClearCellsBody,
  CreateSheetBody,
  CreateSpreadsheetBody,
  ListSpreadsheetsQuery,
  RenameSpreadsheetBody,
  ShareCandidatesQuery,
  StructureBody,
  UpdateSheetBody,
} from '../validators/excelSheet.validator.js'

type SheetParams = { id: string; sheetId: string }
type AccessParams = { id: string; userId: string }

const ok = <T>(req: Request, res: Response, data: T, message = 'OK', status: number = HTTP_STATUS.OK) =>
  sendSuccess(res, data, message, status, String(getRequestId(req)))

export const listSpreadsheets = asyncHandler(async (req, res) => {
  ok(req, res, await spreadsheetService.list(req, req.query as unknown as ListSpreadsheetsQuery))
})

export const createSpreadsheet = asyncHandler(async (req, res) => {
  const data = await spreadsheetService.create(req, req.body as CreateSpreadsheetBody)
  ok(req, res, data, 'Spreadsheet created', HTTP_STATUS.CREATED)
})

export const getSpreadsheet = asyncHandler(async (req, res) => {
  ok(req, res, await spreadsheetService.get(req, String(req.params.id)))
})

export const renameSpreadsheet = asyncHandler(async (req, res) => {
  const data = await spreadsheetService.rename(req, String(req.params.id), req.body as RenameSpreadsheetBody)
  ok(req, res, data, 'Spreadsheet renamed')
})

export const deleteSpreadsheet = asyncHandler(async (req, res) => {
  await spreadsheetService.remove(req, String(req.params.id))
  ok(req, res, null, 'Spreadsheet deleted')
})

export const importSpreadsheet = asyncHandler(async (req, res) => {
  const id = await spreadsheetImportService.import(req, req.file)
  const data = await spreadsheetService.get(req, id, false)
  ok(req, res, data, 'Spreadsheet imported', HTTP_STATUS.CREATED)
})

export const exportSpreadsheet = asyncHandler(async (req, res) => {
  const result = await spreadsheetExportService.export(req, String(req.params.id))
  const encoded = encodeURIComponent(`${result.displayName}.xlsx`)
  res.setHeader('Content-Type', result.contentType)
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"; filename*=UTF-8''${encoded}`)
  res.setHeader('Content-Length', String(result.buffer.byteLength))
  res.setHeader('Cache-Control', 'no-store')
  res.status(HTTP_STATUS.OK).send(result.buffer)
})

export const createSheet = asyncHandler(async (req, res) => {
  const data = await sheetService.create(req, String(req.params.id), req.body as CreateSheetBody)
  ok(req, res, data, 'Sheet created', HTTP_STATUS.CREATED)
})

export const updateSheet = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  ok(req, res, await sheetService.update(req, id, sheetId, req.body as UpdateSheetBody), 'Sheet updated')
})

export const deleteSheet = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  await sheetService.remove(req, id, sheetId)
  ok(req, res, null, 'Sheet deleted')
})

export const duplicateSheet = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  ok(req, res, await sheetService.duplicate(req, id, sheetId), 'Sheet duplicated', HTTP_STATUS.CREATED)
})

export const readCells = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  ok(req, res, await cellService.readRange(req, id, sheetId, req.query as unknown as CellRange))
})

export const updateCells = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  ok(req, res, await cellService.bulkUpdate(req, id, sheetId, req.body as BulkUpdateCellsBody), 'Saved')
})

export const clearCells = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  ok(req, res, await cellService.clear(req, id, sheetId, req.body as ClearCellsBody), 'Cleared')
})

export const getChanges = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  const { sinceRevision } = req.query as unknown as ChangesQuery
  ok(req, res, await cellService.changes(req, id, sheetId, sinceRevision))
})

export const changeRows = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  ok(req, res, await structureService.apply(req, id, sheetId, 'row', req.body as StructureBody))
})

export const changeColumns = asyncHandler(async (req, res) => {
  const { id, sheetId } = req.params as SheetParams
  ok(req, res, await structureService.apply(req, id, sheetId, 'col', req.body as StructureBody))
})

export const listAccess = asyncHandler(async (req, res) => {
  ok(req, res, await spreadsheetAccessService.listAccess(req, String(req.params.id)))
})

export const setAccess = asyncHandler(async (req, res) => {
  const { id, userId } = req.params as AccessParams
  const { role } = req.body as AccessBody
  ok(req, res, await spreadsheetAccessService.setAccess(req, id, userId, role), 'Access updated')
})

export const revokeAccess = asyncHandler(async (req, res) => {
  const { id, userId } = req.params as AccessParams
  await spreadsheetAccessService.revokeAccess(req, id, userId)
  ok(req, res, null, 'Access removed')
})

export const shareCandidates = asyncHandler(async (req, res) => {
  const { search } = req.query as unknown as ShareCandidatesQuery
  ok(req, res, await spreadsheetAccessService.shareCandidates(req, search))
})
