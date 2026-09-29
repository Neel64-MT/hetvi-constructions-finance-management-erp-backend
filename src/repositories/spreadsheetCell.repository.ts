import { Prisma } from '@prisma/client'
import { prisma } from '../config/database.js'
import type { CellRange } from '../shared/spreadsheet/address.js'
import type { CellFormat, CellWrite, SpreadsheetCellType, StoredCell } from '../services/excelSheet/types.js'

type Client = Prisma.TransactionClient | typeof prisma

type RawCellRow = {
  row_index: number
  col_index: number
  value_type: SpreadsheetCellType | null
  text_value: string | null
  number_value: number | null
  bool_value: boolean | null
  date_value: Date | null
  formula: string | null
  format: CellFormat | null
  version: number
}

export type LockedSheet = {
  id: string
  revision: number
  structureVersion: number
  rowCount: number
  columnCount: number
  columnWidths: unknown
  rowHeights: unknown
  merges: unknown
  validations: unknown
  filter: unknown
}

const CELL_COLUMNS = Prisma.sql`row_index, col_index, value_type, text_value, number_value, bool_value, date_value, formula, format, version`

function mapRaw(r: RawCellRow): StoredCell {
  return {
    rowIndex: r.row_index,
    colIndex: r.col_index,
    valueType: r.value_type,
    textValue: r.text_value,
    numberValue: r.number_value === null ? null : Number(r.number_value),
    boolValue: r.bool_value,
    dateValue: r.date_value,
    formula: r.formula,
    format: r.format,
    version: r.version,
  }
}

const cellSelect = {
  rowIndex: true,
  colIndex: true,
  valueType: true,
  textValue: true,
  numberValue: true,
  boolValue: true,
  dateValue: true,
  formula: true,
  format: true,
  version: true,
} as const

export class SpreadsheetCellRepository {
  /** Row-locks the sheet for the rest of the transaction (serializes writers per sheet). */
  async lockSheet(tx: Prisma.TransactionClient, sheetId: string): Promise<LockedSheet | null> {
    const rows = await tx.$queryRaw<
      {
        id: string
        revision: number
        structure_version: number
        row_count: number
        column_count: number
        column_widths: unknown
        row_heights: unknown
        merges: unknown
        validations: unknown
        filter: unknown
      }[]
    >(Prisma.sql`
      SELECT id, revision, structure_version, row_count, column_count, column_widths, row_heights, merges, validations, filter
      FROM spreadsheet_sheets WHERE id = ${sheetId}::uuid FOR UPDATE`)
    const r = rows[0]
    if (!r) return null
    return {
      id: r.id,
      revision: r.revision,
      structureVersion: r.structure_version,
      rowCount: r.row_count,
      columnCount: r.column_count,
      columnWidths: r.column_widths,
      rowHeights: r.row_heights,
      merges: r.merges,
      validations: r.validations,
      filter: r.filter,
    }
  }

  async readRange(sheetId: string, range: CellRange, client: Client = prisma): Promise<StoredCell[]> {
    const rows = await client.spreadsheetCell.findMany({
      where: {
        sheetId,
        rowIndex: { gte: range.r1, lte: range.r2 },
        colIndex: { gte: range.c1, lte: range.c2 },
      },
      select: cellSelect,
      orderBy: [{ rowIndex: 'asc' }, { colIndex: 'asc' }],
    })
    return rows.map((r) => ({ ...r, format: (r.format as CellFormat | null) ?? null }))
  }

  /** Reads all cells of a sheet in primary-key order, `chunk` rows at a time. */
  async *iterateSheet(sheetId: string, chunk = 5_000, client: Client = prisma): AsyncGenerator<StoredCell[]> {
    let lastRow = -1
    let lastCol = -1
    for (;;) {
      const rows = await client.$queryRaw<RawCellRow[]>(Prisma.sql`
        SELECT ${CELL_COLUMNS} FROM spreadsheet_cells
        WHERE sheet_id = ${sheetId}::uuid AND (row_index, col_index) > (${lastRow}::int, ${lastCol}::int)
        ORDER BY row_index, col_index LIMIT ${chunk}`)
      if (rows.length === 0) return
      const mapped = rows.map(mapRaw)
      yield mapped
      const last = mapped[mapped.length - 1]
      lastRow = last.rowIndex
      lastCol = last.colIndex
      if (rows.length < chunk) return
    }
  }

  async findMany(
    tx: Client,
    sheetId: string,
    coords: { row: number; col: number }[],
  ): Promise<Map<string, StoredCell>> {
    const out = new Map<string, StoredCell>()
    if (coords.length === 0) return out
    const rows = coords.map((c) => c.row)
    const cols = coords.map((c) => c.col)
    const found = await tx.$queryRaw<RawCellRow[]>(Prisma.sql`
      SELECT ${Prisma.raw('c.row_index, c.col_index, c.value_type, c.text_value, c.number_value, c.bool_value, c.date_value, c.formula, c.format, c.version')}
      FROM spreadsheet_cells c
      JOIN unnest(${rows}::int[], ${cols}::int[]) AS t(r, cc) ON c.row_index = t.r AND c.col_index = t.cc
      WHERE c.sheet_id = ${sheetId}::uuid`)
    for (const r of found) out.set(`${r.row_index}:${r.col_index}`, mapRaw(r))
    return out
  }

  /** Bulk upsert in a single statement per chunk. `version` and `updated_revision` are set to `revision`. */
  async upsertMany(
    tx: Client,
    sheetId: string,
    cells: CellWrite[],
    revision: number,
    userId: string | null,
  ): Promise<void> {
    for (let i = 0; i < cells.length; i += 1_000) {
      const part = cells.slice(i, i + 1_000)
      const rows = part.map((c) => c.rowIndex)
      const cols = part.map((c) => c.colIndex)
      const types = part.map((c) => c.valueType)
      const texts = part.map((c) => c.textValue)
      const nums = part.map((c) => c.numberValue)
      const bools = part.map((c) => c.boolValue)
      const dates = part.map((c) => (c.dateValue ? c.dateValue.toISOString() : null))
      const formulas = part.map((c) => c.formula)
      const formats = part.map((c) => (c.format ? JSON.stringify(c.format) : null))
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO spreadsheet_cells (
          sheet_id, row_index, col_index, value_type, text_value, number_value, bool_value,
          date_value, formula, format, version, updated_revision, updated_by_id, updated_at
        )
        SELECT ${sheetId}::uuid, t.r, t.cc, t.vt::spreadsheet_cell_type, t.tv, t.nv, t.bv,
               t.dv::timestamptz, t.f, t.fmt::jsonb, ${revision}::int, ${revision}::int, ${userId}::uuid, now()
        FROM unnest(
          ${rows}::int[], ${cols}::int[], ${types}::text[], ${texts}::text[], ${nums}::float8[],
          ${bools}::boolean[], ${dates}::text[], ${formulas}::text[], ${formats}::text[]
        ) AS t(r, cc, vt, tv, nv, bv, dv, f, fmt)
        ON CONFLICT (sheet_id, row_index, col_index) DO UPDATE SET
          value_type = EXCLUDED.value_type,
          text_value = EXCLUDED.text_value,
          number_value = EXCLUDED.number_value,
          bool_value = EXCLUDED.bool_value,
          date_value = EXCLUDED.date_value,
          formula = EXCLUDED.formula,
          format = EXCLUDED.format,
          version = EXCLUDED.version,
          updated_revision = EXCLUDED.updated_revision,
          updated_by_id = EXCLUDED.updated_by_id,
          updated_at = now()`)
    }
  }

  async deleteMany(tx: Client, sheetId: string, coords: { row: number; col: number }[]): Promise<void> {
    for (let i = 0; i < coords.length; i += 1_000) {
      const part = coords.slice(i, i + 1_000)
      await tx.$executeRaw(Prisma.sql`
        DELETE FROM spreadsheet_cells c
        USING unnest(${part.map((p) => p.row)}::int[], ${part.map((p) => p.col)}::int[]) AS t(r, cc)
        WHERE c.sheet_id = ${sheetId}::uuid AND c.row_index = t.r AND c.col_index = t.cc`)
    }
  }

  /**
   * Clears values in a range. `deleted` cells no longer exist; `updated` cells keep only
   * their formatting. Cells that did not exist are untouched.
   */
  async clearRange(
    tx: Client,
    sheetId: string,
    range: CellRange,
    clearFormat: boolean,
    revision: number,
    userId: string,
  ): Promise<{ deleted: { row: number; col: number }[]; updated: { row: number; col: number }[] }> {
    const where = Prisma.sql`sheet_id = ${sheetId}::uuid
      AND row_index BETWEEN ${range.r1}::int AND ${range.r2}::int
      AND col_index BETWEEN ${range.c1}::int AND ${range.c2}::int`
    const deleted = await tx.$queryRaw<{ row_index: number; col_index: number }[]>(Prisma.sql`
      DELETE FROM spreadsheet_cells WHERE ${where}
      ${clearFormat ? Prisma.empty : Prisma.sql`AND (format IS NULL OR format = '{}'::jsonb)`}
      RETURNING row_index, col_index`)
    let updated: { row_index: number; col_index: number }[] = []
    if (!clearFormat) {
      updated = await tx.$queryRaw<{ row_index: number; col_index: number }[]>(Prisma.sql`
        UPDATE spreadsheet_cells SET value_type = NULL, text_value = NULL, number_value = NULL,
          bool_value = NULL, date_value = NULL, formula = NULL,
          version = ${revision}::int, updated_revision = ${revision}::int,
          updated_by_id = ${userId}::uuid, updated_at = now()
        WHERE ${where} AND value_type IS NOT NULL
        RETURNING row_index, col_index`)
    }
    const toCoord = (r: { row_index: number; col_index: number }) => ({ row: r.row_index, col: r.col_index })
    return { deleted: deleted.map(toCoord), updated: updated.map(toCoord) }
  }

  /**
   * Shifts cells along an axis. Two-step negative-offset update avoids transient
   * primary-key collisions (PK constraints are checked per row, not per statement).
   */
  async shift(tx: Client, sheetId: string, axis: 'row' | 'col', fromIndex: number, delta: number): Promise<void> {
    const column = Prisma.raw(axis === 'row' ? 'row_index' : 'col_index')
    await tx.$executeRaw(Prisma.sql`
      UPDATE spreadsheet_cells SET ${column} = -(${column} + ${delta}::int) - 1
      WHERE sheet_id = ${sheetId}::uuid AND ${column} >= ${fromIndex}::int`)
    await tx.$executeRaw(Prisma.sql`
      UPDATE spreadsheet_cells SET ${column} = -${column} - 1
      WHERE sheet_id = ${sheetId}::uuid AND ${column} < 0`)
  }

  async deleteBand(tx: Client, sheetId: string, axis: 'row' | 'col', index: number, count: number): Promise<void> {
    const column = Prisma.raw(axis === 'row' ? 'row_index' : 'col_index')
    await tx.$executeRaw(Prisma.sql`
      DELETE FROM spreadsheet_cells
      WHERE sheet_id = ${sheetId}::uuid AND ${column} >= ${index}::int AND ${column} < ${index + count}::int`)
  }

  async findFormulas(tx: Client, sheetId: string): Promise<{ row: number; col: number; formula: string }[]> {
    const rows = await tx.$queryRaw<{ row_index: number; col_index: number; formula: string }[]>(Prisma.sql`
      SELECT row_index, col_index, formula FROM spreadsheet_cells
      WHERE sheet_id = ${sheetId}::uuid AND value_type = 'formula' AND formula IS NOT NULL`)
    return rows.map((r) => ({ row: r.row_index, col: r.col_index, formula: r.formula }))
  }

  async updateFormulas(
    tx: Client,
    sheetId: string,
    updates: { row: number; col: number; formula: string }[],
    revision: number,
    userId: string,
  ): Promise<void> {
    for (let i = 0; i < updates.length; i += 1_000) {
      const part = updates.slice(i, i + 1_000)
      await tx.$executeRaw(Prisma.sql`
        UPDATE spreadsheet_cells c SET formula = t.f, version = ${revision}::int,
          updated_revision = ${revision}::int, updated_by_id = ${userId}::uuid, updated_at = now()
        FROM unnest(${part.map((p) => p.row)}::int[], ${part.map((p) => p.col)}::int[], ${part.map((p) => p.formula)}::text[]) AS t(r, cc, f)
        WHERE c.sheet_id = ${sheetId}::uuid AND c.row_index = t.r AND c.col_index = t.cc`)
    }
  }

  async copySheetCells(tx: Client, fromSheetId: string, toSheetId: string): Promise<number> {
    return tx.$executeRaw(Prisma.sql`
      INSERT INTO spreadsheet_cells (
        sheet_id, row_index, col_index, value_type, text_value, number_value, bool_value,
        date_value, formula, format, version, updated_revision, updated_by_id, updated_at
      )
      SELECT ${toSheetId}::uuid, row_index, col_index, value_type, text_value, number_value, bool_value,
             date_value, formula, format, 1, 0, updated_by_id, now()
      FROM spreadsheet_cells WHERE sheet_id = ${fromSheetId}::uuid`)
  }

  async countForSheets(sheetIds: string[], client: Client = prisma): Promise<number> {
    if (sheetIds.length === 0) return 0
    return client.spreadsheetCell.count({ where: { sheetId: { in: sheetIds } } })
  }
}

export const spreadsheetCellRepository = new SpreadsheetCellRepository()
