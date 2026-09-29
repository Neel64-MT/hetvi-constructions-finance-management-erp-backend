import { z } from 'zod'
import { parseRange, type CellRange } from '../shared/spreadsheet/address.js'
import { MAX_FORMULA_LENGTH } from '../shared/spreadsheet/formula/tokenizer.js'
import {
  CONDITION_ARGS,
  FILTER_CONDITIONS,
  FILTER_LIMITS as F,
  findOverlap,
  rangeArea,
  SHEET_RULE_LIMITS as R,
} from '../shared/spreadsheet/sheetRules.js'
import { SPREADSHEET_LIMITS as L } from '../services/excelSheet/limits.js'
import { paginationSchema } from './common.validator.js'

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

const spreadsheetNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(L.MAX_SPREADSHEET_NAME)
  .refine((v) => !CONTROL_CHARS.test(v), 'Name contains invalid characters')

/** Excel sheet-name rules: max 31 chars, none of : \ / ? * [ ] */
export const sheetNameSchema = z
  .string()
  .trim()
  .min(1, 'Sheet name is required')
  .max(L.MAX_SHEET_NAME, `Sheet name must be at most ${L.MAX_SHEET_NAME} characters`)
  .refine((v) => !/[:\\/?*[\]]/.test(v) && !CONTROL_CHARS.test(v), 'Sheet name cannot contain : \\ / ? * [ ]')
  .refine((v) => !v.startsWith("'") && !v.endsWith("'"), 'Sheet name cannot start or end with an apostrophe')

const uuid = z.string().uuid('Invalid identifier')
const versionSchema = z.number().int().min(1)
const rowIndex = z.number().int().min(0).max(L.MAX_ROWS - 1)
const colIndex = z.number().int().min(0).max(L.MAX_COLS - 1)
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Invalid color')

export const spreadsheetParamsSchema = z.object({ id: uuid })
export const sheetParamsSchema = z.object({ id: uuid, sheetId: uuid })
export const accessParamsSchema = z.object({ id: uuid, userId: uuid })

export const listSpreadsheetsQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(200).optional(),
  scope: z.enum(['all', 'owned', 'shared', 'recent']).default('all'),
  sortBy: z.enum(['updatedAt', 'name', 'createdAt', 'lastOpenedAt']).default('updatedAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
})

export const createSpreadsheetBodySchema = z.object({ name: spreadsheetNameSchema }).strict()

export const renameSpreadsheetBodySchema = z
  .object({ name: spreadsheetNameSchema, version: versionSchema })
  .strict()

const widthMap = (min: number, max: number) =>
  z
    .record(z.string().regex(/^\d{1,5}$/, 'Invalid index'), z.number().int().min(min).max(max))
    .refine((m) => Object.keys(m).length <= 2_000, 'Too many entries')

export const createSheetBodySchema = z.object({ name: sheetNameSchema.optional() }).strict()

const orderedRangeSchema = z
  .object({ r1: rowIndex, c1: colIndex, r2: rowIndex, c2: colIndex })
  .strict()
  .refine((r) => r.r2 >= r.r1 && r.c2 >= r.c1, 'Range must run from top-left to bottom-right')

export const mergesSchema = z
  .array(
    orderedRangeSchema
      .refine((r) => rangeArea(r) > 1, 'A merged range must span at least 2 cells')
      .refine((r) => rangeArea(r) <= R.MAX_MERGE_CELLS, 'Merged range is too large'),
  )
  .max(R.MAX_MERGES, `A sheet can have at most ${R.MAX_MERGES} merged ranges`)
  .superRefine((list, ctx) => {
    if (findOverlap(list)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Merged ranges cannot overlap' })
  })

const dropdownOptionSchema = z
  .object({
    value: z
      .string()
      .trim()
      .min(1, 'Dropdown options cannot be empty')
      .max(R.MAX_OPTION_LENGTH, `Dropdown options can be at most ${R.MAX_OPTION_LENGTH} characters`)
      .refine((v) => !CONTROL_CHARS.test(v), 'Dropdown option contains invalid characters'),
    color: hexColor.optional(),
  })
  .strict()

const dropdownRuleSchema = z
  .object({
    id: z.string().regex(/^[\w-]{1,64}$/, 'Invalid rule id'),
    range: orderedRangeSchema,
    type: z.literal('list'),
    options: z
      .array(dropdownOptionSchema)
      .min(1, 'Add at least one dropdown option')
      .max(R.MAX_OPTIONS, `A dropdown can have at most ${R.MAX_OPTIONS} options`)
      .refine(
        (opts) => new Set(opts.map((o) => o.value.toLowerCase())).size === opts.length,
        'Dropdown options must be unique',
      ),
    strict: z.boolean(),
  })
  .strict()

export const validationsSchema = z
  .array(dropdownRuleSchema)
  .max(R.MAX_RULES, `A sheet can have at most ${R.MAX_RULES} dropdown rules`)
  .superRefine((rules, ctx) => {
    if (new Set(rules.map((r) => r.id)).size !== rules.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Dropdown rule ids must be unique' })
    }
    if (findOverlap(rules.map((r) => r.range))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Dropdown rules cannot overlap' })
    }
  })

const filterValue = z.string().max(F.MAX_VALUE_LENGTH)
const filterValues = z.array(filterValue).max(F.MAX_VALUES, `A filter can list at most ${F.MAX_VALUES} values per column`)
const filterArg = z
  .string()
  .max(F.MAX_ARG_LENGTH)
  .refine((v) => !CONTROL_CHARS.test(v), 'Filter value contains invalid characters')

const filterConditionSchema = z
  .object({ type: z.enum(FILTER_CONDITIONS), a: filterArg.optional(), b: filterArg.optional() })
  .strict()
  .refine((c) => CONDITION_ARGS[c.type] < 1 || (c.a ?? '').trim() !== '', 'Enter a value for the condition')
  .refine((c) => CONDITION_ARGS[c.type] < 2 || (c.b ?? '').trim() !== '', 'Enter both values for the condition')

const filterColumnSchema = z
  .object({
    col: colIndex,
    hidden: filterValues.optional(),
    visible: filterValues.optional(),
    condition: filterConditionSchema.optional(),
  })
  .strict()
  .refine((c) => !(c.hidden && c.visible), 'Use either hidden or visible values, not both')

export const filterSchema = z
  .object({ range: orderedRangeSchema, columns: z.array(filterColumnSchema).max(L.MAX_COLS) })
  .strict()
  .superRefine((f, ctx) => {
    const cols = f.columns.map((c) => c.col)
    if (new Set(cols).size !== cols.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Each filter column can appear only once' })
    }
    if (cols.some((c) => c < f.range.c1 || c > f.range.c2)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Filter columns must be inside the filter range' })
    }
    const total = f.columns.reduce((n, c) => n + (c.hidden?.length ?? 0) + (c.visible?.length ?? 0), 0)
    if (total > F.MAX_TOTAL_VALUES) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'The filter lists too many values; use a condition instead' })
    }
  })

export const updateSheetBodySchema = z
  .object({
    version: versionSchema,
    name: sheetNameSchema.optional(),
    position: z.number().int().min(0).max(L.MAX_SHEETS - 1).optional(),
    columnWidths: widthMap(L.MIN_COLUMN_WIDTH, L.MAX_COLUMN_WIDTH).optional(),
    rowHeights: widthMap(L.MIN_ROW_HEIGHT, L.MAX_ROW_HEIGHT).optional(),
    frozenRows: z.number().int().min(0).max(100).optional(),
    frozenCols: z.number().int().min(0).max(26).optional(),
    merges: mergesSchema.optional(),
    validations: validationsSchema.optional(),
    filter: filterSchema.nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 1, 'Nothing to update')

const borderLineSchema = z
  .object({ s: z.enum(['thin', 'medium', 'thick', 'dashed', 'dotted']), c: hexColor.optional() })
  .strict()

export const cellFormatSchema = z
  .object({
    b: z.boolean().optional(),
    i: z.boolean().optional(),
    u: z.boolean().optional(),
    s: z.boolean().optional(),
    fs: z.number().int().min(6).max(72).optional(),
    ha: z.enum(['left', 'center', 'right']).optional(),
    va: z.enum(['top', 'middle', 'bottom']).optional(),
    wrap: z.boolean().optional(),
    nf: z.enum(['general', 'number', 'decimal', 'currency', 'percent', 'date', 'datetime', 'text']).optional(),
    dp: z.number().int().min(0).max(10).optional(),
    df: z.enum(['dd/mm/yyyy', 'mm/dd/yyyy', 'yyyy-mm-dd', 'dd-mmm-yyyy']).optional(),
    fc: hexColor.optional(),
    bg: hexColor.optional(),
    bd: z
      .object({
        t: borderLineSchema.optional(),
        r: borderLineSchema.optional(),
        b: borderLineSchema.optional(),
        l: borderLineSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/

export const cellValueSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), v: z.string().max(L.MAX_TEXT_LENGTH) }).strict(),
  z.object({ type: z.literal('number'), v: z.number().finite() }).strict(),
  z.object({ type: z.literal('boolean'), v: z.boolean() }).strict(),
  z
    .object({
      type: z.literal('date'),
      v: z
        .string()
        .regex(ISO_DATE, 'Invalid date')
        .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date'),
    })
    .strict(),
  z
    .object({
      type: z.literal('formula'),
      v: z.string().startsWith('=', 'Formula must start with "="').min(2).max(MAX_FORMULA_LENGTH),
    })
    .strict(),
])

const cellChangeSchema = z
  .object({
    row: rowIndex,
    col: colIndex,
    /** Version last seen by the client (0 = the client saw an empty cell). */
    baseVersion: z.number().int().min(0),
    value: cellValueSchema.nullable().optional(),
    format: cellFormatSchema.nullable().optional(),
  })
  .strict()
  .refine((c) => c.value !== undefined || c.format !== undefined, 'Each change needs a value or format')

export const bulkUpdateCellsBodySchema = z
  .object({
    clientBatchId: uuid,
    structureVersion: versionSchema,
    changes: z.array(cellChangeSchema).min(1).max(L.MAX_BATCH_CELLS),
  })
  .strict()

const rangeObjectSchema = z
  .object({ r1: rowIndex, c1: colIndex, r2: rowIndex, c2: colIndex })
  .strict()
  .transform((r) => ({
    r1: Math.min(r.r1, r.r2),
    c1: Math.min(r.c1, r.c2),
    r2: Math.max(r.r1, r.r2),
    c2: Math.max(r.c1, r.c2),
  }))

export const clearCellsBodySchema = z
  .object({
    clientBatchId: uuid,
    structureVersion: versionSchema,
    range: rangeObjectSchema,
    clearFormat: z.boolean().default(false),
  })
  .strict()

const qInt = z.coerce.number().int().min(0)

export const readRangeQuerySchema = z
  .object({
    range: z.string().trim().max(32).optional(),
    r1: qInt.optional(),
    c1: qInt.optional(),
    r2: qInt.optional(),
    c2: qInt.optional(),
  })
  .transform((q, ctx): CellRange => {
    let r: CellRange | null = null
    if (q.range) r = parseRange(q.range)
    else if (q.r1 !== undefined && q.c1 !== undefined && q.r2 !== undefined && q.c2 !== undefined) {
      r = { r1: Math.min(q.r1, q.r2), c1: Math.min(q.c1, q.c2), r2: Math.max(q.r1, q.r2), c2: Math.max(q.c1, q.c2) }
    }
    if (!r) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['range'], message: 'Provide a valid range (A1:C10 or r1,c1,r2,c2)' })
      return z.NEVER
    }
    if (r.r2 >= L.MAX_ROWS || r.c2 >= L.MAX_COLS) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['range'], message: 'Range is outside the sheet limits' })
      return z.NEVER
    }
    if ((r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1) > L.RANGE_READ_MAX_CELLS) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['range'], message: 'Range is too large' })
      return z.NEVER
    }
    return r
  })

export const changesQuerySchema = z.object({ sinceRevision: z.coerce.number().int().min(0) })

export const structureBodySchema = z
  .object({
    clientBatchId: uuid,
    structureVersion: versionSchema,
    op: z.enum(['insert', 'delete']),
    index: z.number().int().min(0).max(L.MAX_ROWS),
    count: z.number().int().min(1).max(L.MAX_STRUCTURE_COUNT),
  })
  .strict()

export const accessBodySchema = z.object({ role: z.enum(['editor', 'viewer']) }).strict()

export const shareCandidatesQuerySchema = z.object({ search: z.string().trim().max(100).optional() })

export type ListSpreadsheetsQuery = z.infer<typeof listSpreadsheetsQuerySchema>
export type CreateSpreadsheetBody = z.infer<typeof createSpreadsheetBodySchema>
export type RenameSpreadsheetBody = z.infer<typeof renameSpreadsheetBodySchema>
export type CreateSheetBody = z.infer<typeof createSheetBodySchema>
export type UpdateSheetBody = z.infer<typeof updateSheetBodySchema>
export type BulkUpdateCellsBody = z.infer<typeof bulkUpdateCellsBodySchema>
export type ClearCellsBody = z.infer<typeof clearCellsBodySchema>
export type StructureBody = z.infer<typeof structureBodySchema>
export type AccessBody = z.infer<typeof accessBodySchema>
export type ShareCandidatesQuery = z.infer<typeof shareCandidatesQuerySchema>
export type ChangesQuery = z.infer<typeof changesQuerySchema>
