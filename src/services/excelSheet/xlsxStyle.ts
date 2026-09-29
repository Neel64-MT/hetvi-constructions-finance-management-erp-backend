import type ExcelJS from 'exceljs'
import type { BorderLine, CellFormat } from './types.js'

const DEFAULT_FONT_SIZE = 11
const HEX = /^#[0-9A-F]{6}$/

export function argbToHex(argb: string | undefined): string | undefined {
  if (!argb || typeof argb !== 'string') return undefined
  const rgb = argb.length === 8 ? argb.slice(2) : argb
  const hex = `#${rgb.toUpperCase()}`
  return HEX.test(hex) ? hex : undefined
}

export function hexToArgb(hex: string): string {
  return `FF${hex.slice(1).toUpperCase()}`
}

const zeros = (n: number) => '0'.repeat(n)

/** Excel number format string for our compact format (undefined = General). */
export function numFmtFor(f: CellFormat): string | undefined {
  const dp = f.dp
  switch (f.nf) {
    case 'number':
      return dp ? `#,##0.${zeros(dp)}` : '#,##0'
    case 'decimal':
      return `#,##0.${zeros(dp ?? 2)}`
    case 'currency':
      return `"₹"#,##0${(dp ?? 2) > 0 ? `.${zeros(dp ?? 2)}` : ''}`
    case 'percent':
      return `0${(dp ?? 2) > 0 ? `.${zeros(dp ?? 2)}` : ''}%`
    case 'date':
      return f.df ?? 'dd/mm/yyyy'
    case 'datetime':
      return `${f.df ?? 'dd/mm/yyyy'} hh:mm`
    case 'text':
      return '@'
    default:
      return undefined
  }
}

const DATE_FORMATS: CellFormat['df'][] = ['dd/mm/yyyy', 'mm/dd/yyyy', 'yyyy-mm-dd', 'dd-mmm-yyyy']

/** Best-effort reverse mapping of an Excel number format. */
export function formatFromNumFmt(numFmt: string | undefined): Pick<CellFormat, 'nf' | 'dp' | 'df'> {
  if (!numFmt || numFmt === 'General') return {}
  if (numFmt === '@') return { nf: 'text' }
  const unquoted = numFmt.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '')
  const decimals = (/\.(0+)/.exec(unquoted)?.[1] ?? '').length
  if (unquoted.includes('%')) return { nf: 'percent', dp: decimals }
  if (/[dmy]/i.test(unquoted) && !/[#0]/.test(unquoted)) {
    const lower = unquoted.toLowerCase()
    const df = DATE_FORMATS.find((d) => lower.startsWith(d!)) ?? 'dd/mm/yyyy'
    return { nf: /h/.test(lower) ? 'datetime' : 'date', df }
  }
  if (/[₹$€£]|\[\$/.test(numFmt)) return { nf: 'currency', dp: decimals }
  if (decimals > 0) return { nf: 'decimal', dp: decimals }
  if (/[#0]/.test(unquoted)) return { nf: 'number' }
  return {}
}

const BORDER_TO_EXCEL: Record<BorderLine['s'], ExcelJS.BorderStyle> = {
  thin: 'thin',
  medium: 'medium',
  thick: 'thick',
  dashed: 'dashed',
  dotted: 'dotted',
}

function excelBorderToLine(b: Partial<ExcelJS.Border> | undefined): BorderLine | undefined {
  if (!b?.style) return undefined
  const s: BorderLine['s'] =
    b.style === 'medium' || b.style === 'mediumDashed'
      ? 'medium'
      : b.style === 'thick' || b.style === 'double'
        ? 'thick'
        : b.style === 'dashed' || b.style === 'dashDot' || b.style === 'dashDotDot'
          ? 'dashed'
          : b.style === 'dotted' || b.style === 'hair'
            ? 'dotted'
            : 'thin'
  const c = argbToHex(b.color?.argb)
  return c ? { s, c } : { s }
}

/** Applies our compact format to an exceljs cell. */
export function applyFormatToExcelCell(cell: ExcelJS.Cell, f: CellFormat | null): void {
  if (!f) return
  const font: Partial<ExcelJS.Font> = {}
  if (f.b) font.bold = true
  if (f.i) font.italic = true
  if (f.u) font.underline = true
  if (f.s) font.strike = true
  if (f.fs) font.size = f.fs
  if (f.fc) font.color = { argb: hexToArgb(f.fc) }
  if (Object.keys(font).length) cell.font = font
  if (f.ha || f.va || f.wrap) {
    cell.alignment = {
      ...(f.ha ? { horizontal: f.ha } : {}),
      ...(f.va ? { vertical: f.va } : {}),
      ...(f.wrap ? { wrapText: true } : {}),
    }
  }
  if (f.bg) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hexToArgb(f.bg) } }
  if (f.bd) {
    const side = (l?: BorderLine): Partial<ExcelJS.Border> | undefined =>
      l ? { style: BORDER_TO_EXCEL[l.s], ...(l.c ? { color: { argb: hexToArgb(l.c) } } : {}) } : undefined
    const border: Partial<ExcelJS.Borders> = {}
    if (f.bd.t) border.top = side(f.bd.t)
    if (f.bd.r) border.right = side(f.bd.r)
    if (f.bd.b) border.bottom = side(f.bd.b)
    if (f.bd.l) border.left = side(f.bd.l)
    cell.border = border
  }
  const numFmt = numFmtFor(f)
  if (numFmt) cell.numFmt = numFmt
}

/** Reads basic formatting from an exceljs cell into our compact format. */
export function formatFromExcelCell(cell: ExcelJS.Cell): CellFormat | null {
  const f: CellFormat = {}
  const font = cell.font
  if (font) {
    if (font.bold) f.b = true
    if (font.italic) f.i = true
    if (font.underline) f.u = true
    if (font.strike) f.s = true
    if (typeof font.size === 'number' && font.size !== DEFAULT_FONT_SIZE && font.size >= 6 && font.size <= 72) {
      f.fs = Math.round(font.size)
    }
    const fc = argbToHex(font.color?.argb)
    if (fc && fc !== '#000000') f.fc = fc
  }
  const al = cell.alignment
  if (al) {
    if (al.horizontal === 'left' || al.horizontal === 'center' || al.horizontal === 'right') f.ha = al.horizontal
    if (al.vertical === 'top' || al.vertical === 'middle' || al.vertical === 'bottom') f.va = al.vertical
    if (al.wrapText) f.wrap = true
  }
  const fill = cell.fill
  if (fill && fill.type === 'pattern' && fill.pattern === 'solid') {
    const bg = argbToHex(fill.fgColor?.argb)
    if (bg && bg !== '#FFFFFF') f.bg = bg
  }
  const b = cell.border
  if (b) {
    const bd: NonNullable<CellFormat['bd']> = {}
    const t = excelBorderToLine(b.top)
    const r = excelBorderToLine(b.right)
    const bo = excelBorderToLine(b.bottom)
    const l = excelBorderToLine(b.left)
    if (t) bd.t = t
    if (r) bd.r = r
    if (bo) bd.b = bo
    if (l) bd.l = l
    if (Object.keys(bd).length) f.bd = bd
  }
  const nf = formatFromNumFmt(cell.numFmt)
  if (nf.nf) {
    f.nf = nf.nf
    if (nf.dp !== undefined && nf.dp <= 10) f.dp = nf.dp
    if (nf.df) f.df = nf.df
  }
  return Object.keys(f).length ? f : null
}
