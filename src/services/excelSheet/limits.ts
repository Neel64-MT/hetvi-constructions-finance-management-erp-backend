/** Hard limits for the Excel Sheet module (validated server-side on every request). */
export const SPREADSHEET_LIMITS = {
  MAX_ROWS: 50_000,
  MAX_COLS: 500,
  MAX_SHEETS: 50,
  DEFAULT_ROWS: 1_000,
  DEFAULT_COLS: 26,
  /** Cells per bulk update request; keeps payloads under the global JSON body limit. */
  MAX_BATCH_CELLS: 2_000,
  /** Max area (rows x cols) of a single range read. */
  RANGE_READ_MAX_CELLS: 100_000,
  /** Max rows/columns inserted or deleted in one structural operation. */
  MAX_STRUCTURE_COUNT: 10_000,
  /** Excel's per-cell text limit. */
  MAX_TEXT_LENGTH: 32_767,
  /** Total cells accepted by a single import / produced by an export. */
  IMPORT_MAX_CELLS: 500_000,
  EXPORT_MAX_CELLS: 500_000,
  /** Change polling: beyond these the client is told to resync its viewport. */
  CHANGES_MAX_REVISIONS: 500,
  CHANGES_MAX_CELLS: 5_000,
  /** Change batches retained per sheet (older ones are pruned). */
  BATCH_RETENTION: 1_000,
  MAX_SHEET_NAME: 31,
  MAX_SPREADSHEET_NAME: 255,
  MIN_COLUMN_WIDTH: 16,
  MAX_COLUMN_WIDTH: 2_000,
  MIN_ROW_HEIGHT: 12,
  MAX_ROW_HEIGHT: 1_000,
  WRITE_CHUNK: 1_000,
} as const
