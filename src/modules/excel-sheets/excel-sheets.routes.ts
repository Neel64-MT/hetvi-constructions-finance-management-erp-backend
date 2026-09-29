import { Router } from 'express'
import {
  changeColumns,
  changeRows,
  clearCells,
  createSheet,
  createSpreadsheet,
  deleteSheet,
  deleteSpreadsheet,
  duplicateSheet,
  exportSpreadsheet,
  getChanges,
  getSpreadsheet,
  importSpreadsheet,
  listAccess,
  listSpreadsheets,
  readCells,
  renameSpreadsheet,
  revokeAccess,
  setAccess,
  shareCandidates,
  updateCells,
  updateSheet,
} from '../../controllers/excelSheet.controller.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import {
  exportRateLimiter,
  importRateLimiter,
  spreadsheetRateLimiter,
} from '../../middleware/rateLimit.middleware.js'
import { uploadSingle } from '../../middleware/upload.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import {
  accessBodySchema,
  accessParamsSchema,
  bulkUpdateCellsBodySchema,
  changesQuerySchema,
  clearCellsBodySchema,
  createSheetBodySchema,
  createSpreadsheetBodySchema,
  listSpreadsheetsQuerySchema,
  readRangeQuerySchema,
  renameSpreadsheetBodySchema,
  shareCandidatesQuerySchema,
  sheetParamsSchema,
  spreadsheetParamsSchema,
  structureBodySchema,
  updateSheetBodySchema,
} from '../../validators/excelSheet.validator.js'

const READ = requirePermissions(PERMISSIONS.SPREADSHEETS_READ)
const WRITE = requirePermissions(PERMISSIONS.SPREADSHEETS_READ, PERMISSIONS.SPREADSHEETS_WRITE)
const byId = validate({ params: spreadsheetParamsSchema })
const bySheet = validate({ params: sheetParamsSchema })

const router = Router()
router.use(authenticate, spreadsheetRateLimiter)

router.get('/', READ, validate({ query: listSpreadsheetsQuerySchema }), listSpreadsheets)
router.post('/', WRITE, validate({ body: createSpreadsheetBodySchema }), createSpreadsheet)
router.get('/share-candidates', WRITE, validate({ query: shareCandidatesQuerySchema }), shareCandidates)
router.post('/import', importRateLimiter, WRITE, uploadSingle, importSpreadsheet)

router.get('/:id', READ, byId, getSpreadsheet)
router.patch('/:id', WRITE, validate({ params: spreadsheetParamsSchema, body: renameSpreadsheetBodySchema }), renameSpreadsheet)
router.delete('/:id', WRITE, byId, deleteSpreadsheet)
router.get('/:id/export', exportRateLimiter, READ, byId, exportSpreadsheet)

router.get('/:id/access', WRITE, byId, listAccess)
router.put('/:id/access/:userId', WRITE, validate({ params: accessParamsSchema, body: accessBodySchema }), setAccess)
router.delete('/:id/access/:userId', WRITE, validate({ params: accessParamsSchema }), revokeAccess)

router.post('/:id/sheets', WRITE, validate({ params: spreadsheetParamsSchema, body: createSheetBodySchema }), createSheet)
router.patch('/:id/sheets/:sheetId', WRITE, validate({ params: sheetParamsSchema, body: updateSheetBodySchema }), updateSheet)
router.delete('/:id/sheets/:sheetId', WRITE, bySheet, deleteSheet)
router.post('/:id/sheets/:sheetId/duplicate', WRITE, bySheet, duplicateSheet)

router.get('/:id/sheets/:sheetId/cells', READ, validate({ params: sheetParamsSchema, query: readRangeQuerySchema }), readCells)
router.patch(
  '/:id/sheets/:sheetId/cells',
  WRITE,
  validate({ params: sheetParamsSchema, body: bulkUpdateCellsBodySchema }),
  updateCells,
)
router.post(
  '/:id/sheets/:sheetId/cells/clear',
  WRITE,
  validate({ params: sheetParamsSchema, body: clearCellsBodySchema }),
  clearCells,
)
router.get('/:id/sheets/:sheetId/changes', READ, validate({ params: sheetParamsSchema, query: changesQuerySchema }), getChanges)
router.post('/:id/sheets/:sheetId/rows', WRITE, validate({ params: sheetParamsSchema, body: structureBodySchema }), changeRows)
router.post(
  '/:id/sheets/:sheetId/columns',
  WRITE,
  validate({ params: sheetParamsSchema, body: structureBodySchema }),
  changeColumns,
)

export default router
