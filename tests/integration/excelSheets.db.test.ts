/**
 * Database-backed tests for the Excel Sheet module.
 * Opt-in: set SPREADSHEET_DB_TESTS=1 (uses DATABASE_URL; creates and removes its own users).
 */
import { randomUUID } from 'node:crypto'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { prisma } from '../../src/config/database.js'
import { tokenService } from '../../src/services/token.service.js'

const enabled = process.env.SPREADSHEET_DB_TESTS === '1'
const BASE = '/api/v1/excel-sheets'

type TestUser = { id: string; token: string }

async function makeUser(label: string, withRole: boolean): Promise<TestUser> {
  const user = await prisma.user.create({
    data: {
      email: `xs-${label}-${randomUUID()}@test.local`,
      name: `XS ${label}`,
      passwordHash: 'not-a-real-hash',
    },
  })
  if (withRole) {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'user' } })
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } })
  }
  const { token } = tokenService.signAccessToken({ sub: user.id, email: user.email, roles: ['user'], tv: 0 })
  return { id: user.id, token }
}

describe.skipIf(!enabled)('excel sheets (database)', () => {
  const app = createApp()
  let owner: TestUser
  let editor: TestUser
  let viewer: TestUser
  let stranger: TestUser
  let noPerm: TestUser
  const created: string[] = []

  const as = (u: TestUser) => ({
    get: (p: string) => request(app).get(p).set('Authorization', `Bearer ${u.token}`),
    post: (p: string) => request(app).post(p).set('Authorization', `Bearer ${u.token}`),
    patch: (p: string) => request(app).patch(p).set('Authorization', `Bearer ${u.token}`),
    put: (p: string) => request(app).put(p).set('Authorization', `Bearer ${u.token}`),
    del: (p: string) => request(app).delete(p).set('Authorization', `Bearer ${u.token}`),
  })

  async function createSheetBook(name = 'Test book') {
    const res = await as(owner).post(BASE).send({ name })
    expect(res.status).toBe(201)
    created.push(res.body.data.id)
    return res.body.data as { id: string; sheets: { id: string; structureVersion: number; version: number }[] }
  }

  beforeAll(async () => {
    owner = await makeUser('owner', true)
    editor = await makeUser('editor', true)
    viewer = await makeUser('viewer', true)
    stranger = await makeUser('stranger', true)
    noPerm = await makeUser('noperm', false)
  })

  afterAll(async () => {
    const ids = [owner, editor, viewer, stranger, noPerm].filter(Boolean).map((u) => u.id)
    const owned = await prisma.spreadsheet.findMany({ where: { ownerId: { in: ids } }, select: { id: true } })
    await prisma.spreadsheet.deleteMany({ where: { id: { in: [...created, ...owned.map((o) => o.id)] } } })
    await prisma.user.deleteMany({ where: { id: { in: ids } } })
  })

  it('creates, lists, renames and soft-deletes a spreadsheet', async () => {
    const book = await createSheetBook('CRUD book')
    expect(book.sheets).toHaveLength(1)

    const list = await as(owner).get(`${BASE}?search=CRUD`)
    expect(list.status).toBe(200)
    expect(list.body.data.items.some((i: { id: string }) => i.id === book.id)).toBe(true)

    const got = await as(owner).get(`${BASE}/${book.id}`)
    const renamed = await as(owner).patch(`${BASE}/${book.id}`).send({ name: 'Renamed', version: got.body.data.version })
    expect(renamed.status).toBe(200)
    expect(renamed.body.data.name).toBe('Renamed')

    const stale = await as(owner).patch(`${BASE}/${book.id}`).send({ name: 'Stale', version: got.body.data.version })
    expect(stale.status).toBe(409)

    const del = await as(owner).del(`${BASE}/${book.id}`)
    expect(del.status).toBe(200)
    expect((await as(owner).get(`${BASE}/${book.id}`)).status).toBe(404)
  })

  it('enforces owner / editor / viewer / stranger permissions', async () => {
    const book = await createSheetBook('Perm book')
    const sheet = book.sheets[0]
    const cells = `${BASE}/${book.id}/sheets/${sheet.id}/cells`

    expect((await as(stranger).get(`${BASE}/${book.id}`)).status).toBe(404)
    expect((await as(noPerm).get(`${BASE}/${book.id}`)).status).toBe(403)
    expect((await as(stranger).get(`${cells}?range=A1:B2`)).status).toBe(404)

    expect((await as(owner).put(`${BASE}/${book.id}/access/${editor.id}`).send({ role: 'editor' })).status).toBe(200)
    expect((await as(owner).put(`${BASE}/${book.id}/access/${viewer.id}`).send({ role: 'viewer' })).status).toBe(200)

    const change = (row: number) => ({
      clientBatchId: randomUUID(),
      structureVersion: sheet.structureVersion,
      changes: [{ row, col: 0, baseVersion: 0, value: { type: 'text', v: 'x' } }],
    })
    expect((await as(viewer).patch(cells).send(change(0))).status).toBe(403)
    expect((await as(viewer).get(`${cells}?range=A1:B2`)).status).toBe(200)
    expect((await as(editor).patch(cells).send(change(1))).status).toBe(200)
    expect((await as(editor).patch(`${BASE}/${book.id}`).send({ name: 'Nope', version: 1 })).status).toBe(403)
    expect((await as(editor).del(`${BASE}/${book.id}`)).status).toBe(403)
    expect((await as(editor).get(`${BASE}/${book.id}/access`)).status).toBe(403)

    const access = await as(owner).get(`${BASE}/${book.id}/access`)
    expect(access.body.data).toHaveLength(3)

    expect((await as(owner).del(`${BASE}/${book.id}/access/${viewer.id}`)).status).toBe(200)
    expect((await as(viewer).get(`${BASE}/${book.id}`)).status).toBe(404)
    expect((await as(owner).del(`${BASE}/${book.id}/access/${owner.id}`)).status).toBe(422)

    const shared = await as(editor).get(`${BASE}?scope=shared`)
    expect(shared.body.data.items.some((i: { id: string }) => i.id === book.id)).toBe(true)
  })

  it('persists typed values, detects conflicts and replays duplicate batches', async () => {
    const book = await createSheetBook('Cells book')
    const sheet = book.sheets[0]
    const cells = `${BASE}/${book.id}/sheets/${sheet.id}/cells`
    const batchId = randomUUID()
    const body = {
      clientBatchId: batchId,
      structureVersion: sheet.structureVersion,
      changes: [
        { row: 0, col: 0, baseVersion: 0, value: { type: 'number', v: 12.5 } },
        { row: 0, col: 1, baseVersion: 0, value: { type: 'text', v: 'hello' } },
        { row: 1, col: 0, baseVersion: 0, value: { type: 'boolean', v: true } },
        { row: 1, col: 1, baseVersion: 0, value: { type: 'date', v: '2026-01-31' } },
        { row: 2, col: 0, baseVersion: 0, value: { type: 'formula', v: '=A1*2' }, format: { b: true, bg: '#FFEE00' } },
      ],
    }
    const first = await as(owner).patch(cells).send(body)
    expect(first.status).toBe(200)
    const rev = first.body.data.revision

    const replay = await as(owner).patch(cells).send(body)
    expect(replay.status).toBe(200)
    expect(replay.body.data.revision).toBe(rev)
    expect(replay.body.data.replayed).toBe(true)

    const read = await as(owner).get(`${cells}?range=A1:B3`)
    const byAddr = Object.fromEntries(
      read.body.data.cells.map((c: { row: number; col: number }) => [`${c.row}:${c.col}`, c]),
    )
    expect(byAddr['0:0']).toMatchObject({ type: 'number', v: 12.5 })
    expect(byAddr['0:1']).toMatchObject({ type: 'text', v: 'hello' })
    expect(byAddr['1:0']).toMatchObject({ type: 'boolean', v: true })
    expect(byAddr['1:1'].type).toBe('date')
    expect(byAddr['2:0']).toMatchObject({ type: 'formula', v: '=A1*2', format: { b: true, bg: '#FFEE00' } })

    const conflict = await as(editor).patch(cells).send({
      clientBatchId: randomUUID(),
      structureVersion: sheet.structureVersion,
      changes: [{ row: 0, col: 0, baseVersion: 0, value: { type: 'number', v: 1 } }],
    })
    expect(conflict.status).toBe(404)

    await as(owner).put(`${BASE}/${book.id}/access/${editor.id}`).send({ role: 'editor' })
    const stale = await as(editor).patch(cells).send({
      clientBatchId: randomUUID(),
      structureVersion: sheet.structureVersion,
      changes: [{ row: 0, col: 0, baseVersion: 0, value: { type: 'number', v: 1 } }],
    })
    expect(stale.status).toBe(409)
    expect(stale.body.errors.details.reason).toBe('CELL_CONFLICT')
    expect(stale.body.errors.details.cells[0]).toMatchObject({ row: 0, col: 0, v: 12.5 })

    const changes = await as(viewer).get(`${BASE}/${book.id}/sheets/${sheet.id}/changes?sinceRevision=0`)
    expect(changes.status).toBe(404)
    const ownerChanges = await as(owner).get(`${BASE}/${book.id}/sheets/${sheet.id}/changes?sinceRevision=0`)
    expect(ownerChanges.body.data.resync).toBe(false)
    expect(ownerChanges.body.data.cells).toHaveLength(5)

    const cleared = await as(owner)
      .post(`${cells}/clear`)
      .send({ clientBatchId: randomUUID(), structureVersion: sheet.structureVersion, range: { r1: 0, c1: 0, r2: 1, c2: 1 } })
    expect(cleared.status).toBe(200)
    const after = await as(owner).get(`${cells}?range=A1:B3`)
    expect(after.body.data.cells).toHaveLength(1)
  })

  it('handles simultaneous updates to different cells without losing data', async () => {
    const book = await createSheetBook('Parallel book')
    const sheet = book.sheets[0]
    const cells = `${BASE}/${book.id}/sheets/${sheet.id}/cells`
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        as(owner)
          .patch(cells)
          .send({
            clientBatchId: randomUUID(),
            structureVersion: sheet.structureVersion,
            changes: [{ row: i, col: 0, baseVersion: 0, value: { type: 'number', v: i } }],
          }),
      ),
    )
    expect(results.every((r) => r.status === 200)).toBe(true)
    expect(new Set(results.map((r) => r.body.data.revision)).size).toBe(8)
    const read = await as(owner).get(`${cells}?range=A1:A8`)
    expect(read.body.data.cells).toHaveLength(8)

    const same = await Promise.all(
      Array.from({ length: 4 }, () =>
        as(owner)
          .patch(cells)
          .send({
            clientBatchId: randomUUID(),
            structureVersion: sheet.structureVersion,
            changes: [{ row: 20, col: 0, baseVersion: 0, value: { type: 'text', v: 'race' } }],
          }),
      ),
    )
    expect(same.filter((r) => r.status === 200)).toHaveLength(1)
    expect(same.filter((r) => r.status === 409)).toHaveLength(3)
  })

  it('inserts/deletes rows, shifts formulas and rejects stale structure versions', async () => {
    const book = await createSheetBook('Structure book')
    const sheet = book.sheets[0]
    const base = `${BASE}/${book.id}/sheets/${sheet.id}`
    await as(owner)
      .patch(`${base}/cells`)
      .send({
        clientBatchId: randomUUID(),
        structureVersion: sheet.structureVersion,
        changes: [
          { row: 0, col: 0, baseVersion: 0, value: { type: 'number', v: 1 } },
          { row: 1, col: 0, baseVersion: 0, value: { type: 'number', v: 2 } },
          { row: 2, col: 0, baseVersion: 0, value: { type: 'formula', v: '=SUM(A1:A2)' } },
        ],
      })
    const ins = await as(owner)
      .post(`${base}/rows`)
      .send({ clientBatchId: randomUUID(), structureVersion: sheet.structureVersion, op: 'insert', index: 1, count: 2 })
    expect(ins.status).toBe(200)
    expect(ins.body.data.sheet.rowCount).toBe(1002)
    const sv = ins.body.data.structureVersion
    expect(sv).toBe(sheet.structureVersion + 1)

    const read = await as(owner).get(`${base}/cells?range=A1:A10`)
    const formula = read.body.data.cells.find((c: { type: string }) => c.type === 'formula')
    expect(formula).toMatchObject({ row: 4, v: '=SUM(A1:A4)' })

    const stale = await as(owner)
      .patch(`${base}/cells`)
      .send({
        clientBatchId: randomUUID(),
        structureVersion: sheet.structureVersion,
        changes: [{ row: 9, col: 0, baseVersion: 0, value: { type: 'number', v: 9 } }],
      })
    expect(stale.status).toBe(409)
    expect(stale.body.errors.details.reason).toBe('STRUCTURE_CHANGED')

    const delCols = await as(owner)
      .post(`${base}/columns`)
      .send({ clientBatchId: randomUUID(), structureVersion: sv, op: 'delete', index: 0, count: 1 })
    expect(delCols.status).toBe(200)
    const empty = await as(owner).get(`${base}/cells?range=A1:A10`)
    expect(empty.body.data.cells).toHaveLength(0)

    const changes = await as(owner).get(`${base}/changes?sinceRevision=1`)
    expect(changes.body.data.resync).toBe(true)
  })

  it('creates, renames, duplicates and deletes sheets', async () => {
    const book = await createSheetBook('Sheets book')
    const s1 = book.sheets[0]
    const add = await as(owner).post(`${BASE}/${book.id}/sheets`).send({})
    expect(add.status).toBe(201)
    expect(add.body.data.name).toBe('Sheet2')
    const dupName = await as(owner).post(`${BASE}/${book.id}/sheets`).send({ name: 'sheet2' })
    expect(dupName.status).toBe(409)

    const renamed = await as(owner)
      .patch(`${BASE}/${book.id}/sheets/${add.body.data.id}`)
      .send({ name: 'Data', version: add.body.data.version })
    expect(renamed.status).toBe(200)
    expect(renamed.body.data.name).toBe('Data')
    const bad = await as(owner)
      .patch(`${BASE}/${book.id}/sheets/${add.body.data.id}`)
      .send({ name: 'Bad/Name', version: renamed.body.data.version })
    expect(bad.status).toBe(422)

    await as(owner)
      .patch(`${BASE}/${book.id}/sheets/${s1.id}/cells`)
      .send({
        clientBatchId: randomUUID(),
        structureVersion: s1.structureVersion,
        changes: [{ row: 0, col: 0, baseVersion: 0, value: { type: 'text', v: 'copy me' } }],
      })
    const dup = await as(owner).post(`${BASE}/${book.id}/sheets/${s1.id}/duplicate`)
    expect(dup.status).toBe(201)
    expect(dup.body.data.position).toBe(1)
    const dupCells = await as(owner).get(`${BASE}/${book.id}/sheets/${dup.body.data.id}/cells?range=A1:A1`)
    expect(dupCells.body.data.cells[0].v).toBe('copy me')

    const otherBook = await createSheetBook('Other book')
    const cross = await as(owner).del(`${BASE}/${otherBook.id}/sheets/${s1.id}`)
    expect(cross.status).toBe(404)

    expect((await as(owner).del(`${BASE}/${book.id}/sheets/${s1.id}`)).status).toBe(200)
    const detail = await as(owner).get(`${BASE}/${book.id}`)
    expect(detail.body.data.sheets.map((s: { position: number }) => s.position)).toEqual([0, 1])
    const only = await as(owner).get(`${BASE}/${otherBook.id}`)
    expect((await as(owner).del(`${BASE}/${otherBook.id}/sheets/${only.body.data.sheets[0].id}`)).status).toBe(422)
  })

  it('saves merges and dropdowns, enforces strict lists and shifts both with rows', async () => {
    const book = await createSheetBook('Rules book')
    const sheet = book.sheets[0]
    const base = `${BASE}/${book.id}/sheets/${sheet.id}`
    const rule = {
      id: 'status',
      range: { r1: 1, c1: 1, r2: 9, c2: 1 },
      type: 'list',
      options: [{ value: 'Open', color: '#c6dafc' }, { value: 'Closed' }],
      strict: true,
    }
    const saved = await as(owner)
      .patch(base)
      .send({ version: sheet.version, merges: [{ r1: 0, c1: 0, r2: 0, c2: 2 }], validations: [rule] })
    expect(saved.status).toBe(200)
    expect(saved.body.data.merges).toEqual([{ r1: 0, c1: 0, r2: 0, c2: 2 }])
    expect(saved.body.data.validations).toEqual([rule])
    let version = saved.body.data.version

    const overlap = await as(owner)
      .patch(base)
      .send({ version, merges: [{ r1: 0, c1: 0, r2: 1, c2: 1 }, { r1: 1, c1: 1, r2: 2, c2: 2 }] })
    expect(overlap.status).toBe(422)
    const straddle = await as(owner).patch(base).send({ version, merges: [{ r1: 0, c1: 0, r2: 1, c2: 0 }], frozenRows: 1 })
    expect(straddle.status).toBe(422)
    const outside = await as(owner).patch(base).send({ version, merges: [{ r1: 5000, c1: 0, r2: 5001, c2: 0 }] })
    expect(outside.status).toBe(422)

    const cell = (row: number, v: string) => ({
      clientBatchId: randomUUID(),
      structureVersion: sheet.structureVersion,
      changes: [{ row, col: 1, baseVersion: 0, value: { type: 'text', v } }],
    })
    const rejected = await as(owner).patch(`${base}/cells`).send(cell(2, 'Maybe'))
    expect(rejected.status).toBe(422)
    expect((await as(owner).patch(`${base}/cells`).send(cell(2, 'Open'))).status).toBe(200)

    const del = await as(owner)
      .post(`${base}/rows`)
      .send({ clientBatchId: randomUUID(), structureVersion: sheet.structureVersion, op: 'delete', index: 0, count: 1 })
    expect(del.status).toBe(200)
    expect(del.body.data.sheet.merges).toEqual([])
    expect(del.body.data.sheet.validations[0].range).toEqual({ r1: 0, c1: 1, r2: 8, c2: 1 })
    expect(del.body.data.sheet.version).toBeGreaterThan(version)
    version = del.body.data.sheet.version

    const dup = await as(owner).post(`${base}/duplicate`)
    expect(dup.body.data.validations).toHaveLength(1)
    expect((await as(owner).patch(base).send({ version, validations: [] })).body.data.validations).toEqual([])
  })

  it('saves, shifts, copies, exports and clears a filter', async () => {
    const book = await createSheetBook('Filter book')
    const sheet = book.sheets[0]
    const base = `${BASE}/${book.id}/sheets/${sheet.id}`
    const filter = {
      range: { r1: 0, c1: 0, r2: 20, c2: 2 },
      columns: [
        { col: 1, hidden: ['Closed'] },
        { col: 2, condition: { type: 'gt', a: '100' } },
      ],
    }
    const saved = await as(owner).patch(base).send({ version: sheet.version, filter })
    expect(saved.status).toBe(200)
    expect(saved.body.data.filter).toEqual(filter)
    let version = saved.body.data.version

    const outside = await as(owner)
      .patch(base)
      .send({ version, filter: { ...filter, range: { r1: 0, c1: 0, r2: 5000, c2: 2 } } })
    expect(outside.status).toBe(422)
    const stale = await as(owner).patch(base).send({ version: sheet.version, filter: null })
    expect(stale.status).toBe(409)
    expect(stale.body.errors.details.reason).toBe('VERSION_CONFLICT')
    expect(stale.body.errors.details.sheet.filter).toEqual(filter)

    const ins = await as(owner)
      .post(`${base}/columns`)
      .send({ clientBatchId: randomUUID(), structureVersion: sheet.structureVersion, op: 'insert', index: 0, count: 1 })
    expect(ins.status).toBe(200)
    expect(ins.body.data.sheet.filter).toEqual({
      range: { r1: 0, c1: 1, r2: 20, c2: 3 },
      columns: [
        { col: 2, hidden: ['Closed'] },
        { col: 3, condition: { type: 'gt', a: '100' } },
      ],
    })
    version = ins.body.data.sheet.version

    const dup = await as(owner).post(`${base}/duplicate`)
    expect(dup.body.data.filter.range).toEqual({ r1: 0, c1: 1, r2: 20, c2: 3 })

    const exp = await as(owner)
      .get(`${BASE}/${book.id}/export`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => cb(null, Buffer.concat(chunks)))
      })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(exp.body as ArrayBuffer)
    expect(wb.worksheets[0].autoFilter).toBe('B1:D21')

    const cleared = await as(owner).patch(base).send({ version, filter: null })
    expect(cleared.status).toBe(200)
    expect(cleared.body.data.filter).toBeNull()
  })

  it('exports to xlsx and imports it back', async () => {
    const book = await createSheetBook('Export book')
    const sheet = book.sheets[0]
    await as(owner)
      .patch(`${BASE}/${book.id}/sheets/${sheet.id}/cells`)
      .send({
        clientBatchId: randomUUID(),
        structureVersion: sheet.structureVersion,
        changes: [
          { row: 0, col: 0, baseVersion: 0, value: { type: 'number', v: 5 } },
          { row: 0, col: 1, baseVersion: 0, value: { type: 'formula', v: '=A1*3' }, format: { b: true } },
          { row: 1, col: 0, baseVersion: 0, value: { type: 'text', v: '=HYPERLINK("x")' } },
        ],
      })
    const exp = await as(owner)
      .get(`${BASE}/${book.id}/export`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => cb(null, Buffer.concat(chunks)))
      })
    expect(exp.status).toBe(200)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(exp.body as ArrayBuffer)
    const ws = wb.worksheets[0]
    expect(ws.getCell('A1').value).toBe(5)
    expect(ws.getCell('B1').value).toMatchObject({ formula: 'A1*3', result: 15 })
    expect(ws.getCell('B1').font?.bold).toBe(true)
    expect(ws.getCell('A2').value).toBe('=HYPERLINK("x")')

    const imp = await as(owner)
      .post(`${BASE}/import`)
      .attach('file', exp.body as Buffer, {
        filename: 'round trip.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    expect(imp.status).toBe(201)
    created.push(imp.body.data.id)
    expect(imp.body.data.name).toBe('round trip')
    const impSheet = imp.body.data.sheets[0]
    const read = await as(owner).get(`${BASE}/${imp.body.data.id}/sheets/${impSheet.id}/cells?range=A1:B2`)
    const cells = read.body.data.cells as { row: number; col: number; type: string; v: unknown }[]
    expect(cells.find((c) => c.row === 0 && c.col === 1)).toMatchObject({ type: 'formula', v: '=A1*3' })
    expect(cells.find((c) => c.row === 1 && c.col === 0)).toMatchObject({ type: 'text', v: '=HYPERLINK("x")' })
  })

  it('detects an Excel AutoFilter and its criteria on import', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Payments')
    ws.addRow(['Status', 'Amount'])
    ws.addRow(['Open', 50])
    ws.addRow(['Closed', 150])
    ws.autoFilter = 'A1:B3'
    const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer())
    const part = 'xl/worksheets/sheet1.xml'
    const xml = (await zip.file(part)!.async('string')).replace(
      /<autoFilter ref="A1:B3"\s*\/>/,
      '<autoFilter ref="A1:B3"><filterColumn colId="0"><filters><filter val="Open"/></filters></filterColumn>' +
        '<filterColumn colId="1"><customFilters><customFilter operator="greaterThan" val="100"/></customFilters></filterColumn></autoFilter>',
    )
    zip.file(part, xml)
    const imp = await as(owner)
      .post(`${BASE}/import`)
      .attach('file', await zip.generateAsync({ type: 'nodebuffer' }), {
        filename: 'filtered.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    expect(imp.status).toBe(201)
    created.push(imp.body.data.id)
    expect(imp.body.data.sheets[0].filter).toEqual({
      range: { r1: 0, c1: 0, r2: 2, c2: 1 },
      columns: [
        { col: 0, visible: ['Open'] },
        { col: 1, condition: { type: 'gt', a: '100' } },
      ],
    })
  })

  it('rejects invalid and legacy workbooks', async () => {
    const corrupt = await as(owner)
      .post(`${BASE}/import`)
      .attach('file', Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(200, 1)]), {
        filename: 'broken.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    expect(corrupt.status).toBe(422)

    const xls = await as(owner)
      .post(`${BASE}/import`)
      .attach('file', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]), {
        filename: 'old.xls',
        contentType: 'application/vnd.ms-excel',
      })
    expect(xls.status).toBe(422)
    expect(xls.body.message).toMatch(/\.xls/)

    const text = await as(owner)
      .post(`${BASE}/import`)
      .attach('file', Buffer.from('hello'), { filename: 'fake.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    expect(text.status).toBe(422)
  })

  it('imports a large workbook within limits', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Big')
    for (let r = 1; r <= 5_000; r++) ws.addRow([r, `row ${r}`, r * 1.5, r % 2 === 0])
    const buf = Buffer.from(await wb.xlsx.writeBuffer())
    const imp = await as(owner)
      .post(`${BASE}/import`)
      .attach('file', buf, {
        filename: 'big.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    expect(imp.status).toBe(201)
    created.push(imp.body.data.id)
    const s = imp.body.data.sheets[0]
    expect(s.rowCount).toBe(5_000)
    const read = await as(owner).get(`${BASE}/${imp.body.data.id}/sheets/${s.id}/cells?range=A4990:D5000`)
    expect(read.body.data.cells).toHaveLength(44)
  }, 120_000)
})
