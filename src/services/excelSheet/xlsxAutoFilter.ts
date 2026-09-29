import JSZip from 'jszip'
import { parseRange, type CellRange } from '../../shared/spreadsheet/address.js'
import {
  CONDITION_ARGS,
  FILTER_LIMITS as F,
  filterKey,
  type FilterColumn,
  type FilterCondition,
  type SheetFilter,
} from '../../shared/spreadsheet/sheetRules.js'

/**
 * Reads AutoFilters (range and criteria) straight from the workbook XML, since exceljs keeps
 * only the range. A sheet-level AutoFilter wins; otherwise the first table with filter buttons is used.
 * Criteria the editor cannot express (top 10, dynamic, colour, icon, date groups, OR'ed or
 * mid-string wildcards) are dropped for that column; the range is still kept.
 */

interface XmlElement {
  name: string
  attrs: Record<string, string>
  /** Raw inner XML ('' for self-closing elements). */
  inner: string
}

const decodeXml = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e === 'amp') return '&'
    if (e === 'lt') return '<'
    if (e === 'gt') return '>'
    if (e === 'quot') return '"'
    if (e === 'apos') return "'"
    const code = e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })

function parseAttrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of raw.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[m[1]] = decodeXml(m[2] ?? m[3] ?? '')
  }
  return out
}

/** Elements named `local` (any namespace prefix) directly or indirectly inside `xml`, in order. */
export function findElements(xml: string, local: string): XmlElement[] {
  const out: XmlElement[] = []
  const open = new RegExp(`<((?:[\\w.-]+:)?${local})(\\s[^>]*?)?(/?)>`, 'g')
  let m: RegExpExecArray | null
  while ((m = open.exec(xml))) {
    const name = m[1]
    const attrs = parseAttrs(m[2] ?? '')
    if (m[3] === '/') {
      out.push({ name, attrs, inner: '' })
      continue
    }
    const close = `</${name}>`
    const end = xml.indexOf(close, open.lastIndex)
    if (end < 0) break
    out.push({ name, attrs, inner: xml.slice(open.lastIndex, end) })
    open.lastIndex = end + close.length
  }
  return out
}

const localAttr = (attrs: Record<string, string>, local: string): string | undefined => {
  if (local in attrs) return attrs[local]
  const key = Object.keys(attrs).find((k) => k.endsWith(`:${local}`))
  return key === undefined ? undefined : attrs[key]
}

const isTrue = (v: string | undefined) => v === '1' || v === 'true'

// ---- criteria mapping ------------------------------------------------------------------------

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g

const numeric = (s: string) => s.trim() !== '' && Number.isFinite(Number(s.replace(/,/g, '').trim()))

function condition(type: FilterCondition['type'], a?: string, b?: string): FilterCondition | null {
  const clean = (v: string | undefined) => v?.replace(CONTROL_CHARS, ' ').slice(0, F.MAX_ARG_LENGTH)
  const out: FilterCondition = { type }
  const ca = clean(a)
  const cb = clean(b)
  if (CONDITION_ARGS[type] >= 1) {
    if (!ca?.trim()) return null
    out.a = ca
  }
  if (CONDITION_ARGS[type] >= 2) {
    if (!cb?.trim()) return null
    out.b = cb
  }
  return out
}

/** Splits an Excel wildcard pattern; null when it has wildcards other than a leading/trailing `*`. */
function wildcard(val: string): { core: string; leading: boolean; trailing: boolean } | null {
  const chars: { ch: string; escaped: boolean }[] = []
  for (let i = 0; i < val.length; i++) {
    if (val[i] === '~' && i + 1 < val.length && '*?~'.includes(val[i + 1])) {
      chars.push({ ch: val[++i], escaped: true })
    } else {
      chars.push({ ch: val[i], escaped: false })
    }
  }
  const star = (i: number) => chars[i] && !chars[i].escaped && chars[i].ch === '*'
  const leading = star(0)
  const trailing = chars.length > (leading ? 1 : 0) && star(chars.length - 1)
  const middle = chars.slice(leading ? 1 : 0, trailing ? -1 : undefined)
  if (middle.some((c) => !c.escaped && (c.ch === '*' || c.ch === '?'))) return null
  return { core: middle.map((c) => c.ch).join(''), leading, trailing }
}

const COMPARISONS: Record<string, FilterCondition['type']> = {
  greaterThan: 'gt',
  greaterThanOrEqual: 'gte',
  lessThan: 'lt',
  lessThanOrEqual: 'lte',
}

/** One Excel custom filter as a condition, or null when it has no equivalent. */
export function customFilterCondition(operator: string | undefined, val: string): FilterCondition | null {
  const op = operator ?? 'equal'
  if (COMPARISONS[op]) return numeric(val) ? condition(COMPARISONS[op], val.trim()) : null
  const w = wildcard(val)
  if (!w) return null
  if (op === 'equal') {
    if (w.leading && w.trailing) return w.core === '' ? condition('notEmpty') : condition('textContains', w.core)
    if (w.leading) return w.core === '' ? condition('notEmpty') : condition('textEndsWith', w.core)
    if (w.trailing) return condition('textStartsWith', w.core)
    if (w.core.trim() === '') return condition('empty')
    return numeric(w.core) ? condition('eq', w.core.trim()) : condition('textIs', w.core)
  }
  if (op === 'notEqual') {
    if (w.leading && w.trailing) return w.core === '' ? condition('empty') : condition('textNotContains', w.core)
    if (w.leading || w.trailing) return null
    if (w.core.trim() === '') return condition('notEmpty')
    return condition('neq', w.core)
  }
  return null
}

/** Criteria of one `<filterColumn>`, or null when they cannot be represented. */
function readFilterColumn(el: XmlElement, col: number): FilterColumn | null {
  const [filters] = findElements(el.inner, 'filters')
  if (filters) {
    if (findElements(filters.inner, 'dateGroupItem').length > 0) return null
    const values = new Set<string>()
    for (const f of findElements(filters.inner, 'filter')) values.add(filterKey(f.attrs.val ?? ''))
    if (isTrue(filters.attrs.blank)) values.add('')
    if (values.size === 0 || values.size > F.MAX_VALUES) return null
    return { col, visible: [...values] }
  }
  const [custom] = findElements(el.inner, 'customFilters')
  if (custom) {
    const parts = findElements(custom.inner, 'customFilter')
    if (parts.length === 1) {
      const cond = customFilterCondition(parts[0].attrs.operator, parts[0].attrs.val ?? '')
      return cond ? { col, condition: cond } : null
    }
    if (parts.length === 2 && isTrue(custom.attrs.and)) {
      const lo = parts.find((p) => p.attrs.operator === 'greaterThanOrEqual')
      const hi = parts.find((p) => p.attrs.operator === 'lessThanOrEqual')
      if (lo && hi && numeric(lo.attrs.val ?? '') && numeric(hi.attrs.val ?? '')) {
        const cond = condition('between', lo.attrs.val!.trim(), hi.attrs.val!.trim())
        return cond ? { col, condition: cond } : null
      }
    }
  }
  return null
}

/** Builds a filter from an `<autoFilter>` element, clipped to the imported sheet size. */
export function filterFromElement(el: XmlElement, rowCount: number, columnCount: number): SheetFilter | null {
  const parsed = parseRange((el.attrs.ref ?? '').replace(/\$/g, ''))
  if (!parsed || parsed.r1 >= rowCount || parsed.c1 >= columnCount) return null
  const range: CellRange = {
    r1: parsed.r1,
    c1: parsed.c1,
    r2: Math.min(parsed.r2, rowCount - 1),
    c2: Math.min(parsed.c2, columnCount - 1),
  }
  const columns: FilterColumn[] = []
  let total = 0
  for (const fc of findElements(el.inner, 'filterColumn')) {
    const colId = Number(fc.attrs.colId)
    if (!Number.isInteger(colId) || colId < 0) continue
    const col = range.c1 + colId
    if (col > range.c2 || columns.some((c) => c.col === col)) continue
    const column = readFilterColumn(fc, col)
    if (!column) continue
    total += column.visible?.length ?? 0
    if (total > F.MAX_TOTAL_VALUES) break
    columns.push(column)
  }
  return { range, columns }
}

// ---- package navigation ----------------------------------------------------------------------

/** Resolves a relationship target against the folder of the part that owns it. */
function resolvePart(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = from.split('/').slice(0, -1)
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg && seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

async function readRels(zip: JSZip, part: string): Promise<Map<string, string>> {
  const slash = part.lastIndexOf('/')
  const relsPath = `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`
  const xml = await zip.file(relsPath)?.async('string')
  const out = new Map<string, string>()
  if (!xml) return out
  for (const rel of findElements(xml, 'Relationship')) {
    if (rel.attrs.Id && rel.attrs.Target && rel.attrs.TargetMode !== 'External') {
      out.set(rel.attrs.Id, resolvePart(part, rel.attrs.Target))
    }
  }
  return out
}

/** The `<autoFilter>` element of a worksheet part (or of its first filtered table). */
async function autoFilterElement(zip: JSZip, sheetPart: string): Promise<XmlElement | null> {
  const xml = await zip.file(sheetPart)?.async('string')
  if (!xml) return null
  const [own] = findElements(xml, 'autoFilter')
  if (own) return own
  const tableParts = findElements(xml, 'tablePart')
  if (tableParts.length === 0) return null
  const rels = await readRels(zip, sheetPart)
  for (const tp of tableParts) {
    const id = localAttr(tp.attrs, 'id')
    const path = id ? rels.get(id) : undefined
    const tableXml = path ? await zip.file(path)?.async('string') : undefined
    if (!tableXml) continue
    const [table] = findElements(tableXml, 'table')
    if (table && table.attrs.headerRowCount === '0') continue
    const [filter] = findElements(tableXml, 'autoFilter')
    if (filter) return filter
  }
  return null
}

/**
 * `<autoFilter>` elements keyed by worksheet name. Failures are swallowed: a filter that cannot
 * be read must never block importing the data.
 */
export async function readAutoFilters(buffer: Buffer, sheetNames: Set<string>): Promise<Map<string, XmlElement>> {
  const out = new Map<string, XmlElement>()
  try {
    const zip = await JSZip.loadAsync(buffer)
    const rootXml = await zip.file('_rels/.rels')?.async('string')
    const officeRel = rootXml
      ? findElements(rootXml, 'Relationship').find((r) => r.attrs.Type?.endsWith('/officeDocument'))
      : undefined
    const workbookPart = officeRel?.attrs.Target ? resolvePart('', officeRel.attrs.Target) : 'xl/workbook.xml'
    const workbookXml = await zip.file(workbookPart)?.async('string')
    if (!workbookXml) return out
    const rels = await readRels(zip, workbookPart)
    for (const sheet of findElements(workbookXml, 'sheet')) {
      const name = sheet.attrs.name
      if (!name || !sheetNames.has(name)) continue
      const id = localAttr(sheet.attrs, 'id')
      const part = id ? rels.get(id) : undefined
      if (!part) continue
      const el = await autoFilterElement(zip, part)
      if (el) out.set(name, el)
    }
  } catch {
    return out
  }
  return out
}
