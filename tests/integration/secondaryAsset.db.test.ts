/**
 * Database-backed tests for Balance Sheet → Secondary Asset.
 * Opt-in: set SECONDARY_ASSET_DB_TESTS=1 (uses DATABASE_URL; creates and removes its own rows,
 * all dated in 2099 so they never mix with real data).
 */
import { randomUUID } from 'node:crypto'
import type { Request } from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '../../src/config/database.js'
import { bankEntryService } from '../../src/services/bankEntry.service.js'
import { billService } from '../../src/services/bill.service.js'
import { computeBill } from '../../src/services/bill/computeBill.js'
import { BS_HTC_LINE_ID, dashboardReportsService } from '../../src/services/dashboard/dashboardReports.service.js'
import type { UpdateBillBody } from '../../src/validators/bill.validator.js'
import type { UpdateBankEntryBody } from '../../src/validators/bankEntry.validator.js'

const enabled = process.env.SECONDARY_ASSET_DB_TESTS === '1'
const RANGE = { fromDate: '2099-03-01', toDate: '2099-03-31' }
const DATE = new Date('2099-03-15T00:00:00.000Z')

describe.skipIf(!enabled)('secondary asset (database)', () => {
  const tag = randomUUID().slice(0, 8)
  let userId: string
  let req: Request
  let bankId: string
  let agencyId: string
  let siteId: string
  let siteName: string
  let secondarySiteId: string
  const billIds: string[] = []

  async function createSecondaryEntry(net: number, commissionPercent = 0, mappedToMainSite = false) {
    const entry = await prisma.bankEntry.create({
      data: {
        date: DATE,
        title: `SA party ${tag}`,
        entryType: 'debit',
        amount: net,
        entryClass: 'operating',
        flowType: 'expense',
        bankId,
        agencyId,
        siteId,
        refSiteId: mappedToMainSite ? null : secondarySiteId,
        source: 'import',
        previousBalance: 0,
        balanceAfter: 0,
      },
    })
    const math = computeBill({ netAmount: net, commissionPercent })
    const bill = await prisma.bill.create({
      data: {
        direction: 'inward',
        date: DATE,
        reference: `BNK-SEC-TEST-${tag}-${billIds.length}`,
        agencyId,
        siteName,
        netAmount: net,
        totalAmount: math.totalAmount,
        commissionPercent,
        commissionAmount: math.commissionAmount,
        billKind: 'purchase',
        initialDueAmount: math.initialDueAmount,
        remainingAmount: math.initialDueAmount,
        status: 'open',
        isSecondary: true,
        secondaryBankEntryId: entry.id,
      },
    })
    billIds.push(bill.id)
    return { entryId: entry.id, billId: bill.id }
  }

  async function snapshot() {
    const [bs, pnl] = await Promise.all([
      dashboardReportsService.getBalanceSheet(RANGE),
      dashboardReportsService.getPnl(RANGE),
    ])
    const line = bs.secondaryAssets.lines.find((l) => l.id === agencyId)
    return {
      asset: line?.value ?? 0,
      assetTotal: bs.secondaryAssets.total,
      commission: pnl.totalExpense,
      sectionTitle: bs.secondaryAssets.title,
      loansGiven: bs.loansGiven.total,
    }
  }

  const setCommission = (billId: string, commissionPercent: number) =>
    billService.update(billId, { commissionPercent } as UpdateBillBody, req)

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `sa-${tag}@test.local`, name: 'SA test', passwordHash: 'not-a-real-hash' },
    })
    userId = user.id
    req = {
      user: { id: userId },
      ip: '127.0.0.1',
      socket: {},
      get: () => undefined,
    } as unknown as Request
    const bank = await prisma.bank.create({
      data: { name: `SA bank ${tag}`, accountNumber: tag, ifsc: 'TEST0000001', ccLimit: 1_000_000 },
    })
    bankId = bank.id
    const agency = await prisma.agency.create({ data: { name: `SA agency ${tag}` } })
    agencyId = agency.id
    siteName = `SA main ${tag}`
    const site = await prisma.site.create({ data: { name: siteName } })
    siteId = site.id
    const sec = await prisma.secondarySite.create({ data: { name: `SA sec ${tag}`, siteId } })
    secondarySiteId = sec.id
  })

  afterAll(async () => {
    if (!userId) return
    await prisma.bill.deleteMany({ where: { OR: [{ id: { in: billIds } }, { agencyId }] } })
    await prisma.bankEntry.deleteMany({ where: { bankId } })
    await prisma.secondarySite.deleteMany({ where: { id: secondarySiteId } })
    await prisma.site.deleteMany({ where: { id: siteId } })
    await prisma.bank.deleteMany({ where: { id: bankId } })
    await prisma.agency.deleteMany({ where: { id: agencyId } })
    await prisma.auditLog.deleteMany({ where: { actorUserId: userId } })
    await prisma.user.deleteMany({ where: { id: userId } })
  })

  it('runs the full Secondary Asset lifecycle without double counting', async () => {
    const before = await snapshot()
    expect(before.sectionTitle).toBe('Secondary Asset')

    // Case 1: net 100, commission 0
    const first = await createSecondaryEntry(100)
    let s = await snapshot()
    expect(s.asset).toBe(100)
    expect(s.commission).toBe(0)

    // Case 2: commission 5 → asset 95, P&L 5
    await setCommission(first.billId, 5)
    s = await snapshot()
    expect(s.asset).toBe(95)
    expect(s.commission).toBe(5)
    expect(s.asset + s.commission).toBe(100)

    // Case 4: second entry net 200, commission 10 → total 285, P&L 15
    const second = await createSecondaryEntry(200)
    await setCommission(second.billId, 5)
    s = await snapshot()
    expect(s.asset).toBe(285)
    expect(s.commission).toBe(15)

    // Case 5: edit commission 5 → 8 on the first entry
    await setCommission(first.billId, 8)
    s = await snapshot()
    expect(s.asset).toBe(282)
    expect(s.commission).toBe(18)

    // Case 3: commission 10 on net 100 → 90
    await setCommission(first.billId, 10)
    s = await snapshot()
    expect(s.asset).toBe(90 + 190)
    expect(s.commission).toBe(20)

    // Commission can never exceed net on a Secondary bill
    await expect(setCommission(first.billId, 150)).rejects.toThrow(/cannot exceed Net Amount/)

    // Editing the bank entry amount re-derives the bill on the new Net Amount (10% of 120)
    await bankEntryService.update(first.entryId, { amount: 120 } as UpdateBankEntryBody, req)
    s = await snapshot()
    expect(s.asset).toBe(108 + 190)
    expect(s.commission).toBe(22)

    // Case 6: deleting the bank entry removes its bill, asset and commission
    await bankEntryService.remove(first.entryId, req)
    const deletedBill = await prisma.bill.findUniqueOrThrow({ where: { id: first.billId } })
    expect(deletedBill.deletedAt).not.toBeNull()
    s = await snapshot()
    expect(s.asset).toBe(190)
    expect(s.commission).toBe(10)
    expect(s.loansGiven).toBe(before.loansGiven)
  })

  it('keeps the Secondary flow when the row was mapped to a main site (no Ref Site)', async () => {
    const before = await snapshot()
    const { billId } = await createSecondaryEntry(100, 10, true)

    let s = await snapshot()
    expect(s.asset).toBe(before.asset + 90)
    expect(s.commission).toBe(before.commission + 10)

    // Without its Secondary bill the entry is an ordinary main-site expense again.
    await billService.remove(billId, req)
    s = await snapshot()
    expect(s.asset).toBe(before.asset)
    expect(s.commission).toBe(before.commission + 100)
  })

  it('leaves non-Secondary bills out of Secondary Asset (commission still in P&L)', async () => {
    const before = await snapshot()
    const math = computeBill({ netAmount: 50, commissionPercent: 10 })
    const bill = await prisma.bill.create({
      data: {
        direction: 'inward',
        date: DATE,
        reference: `REG-TEST-${tag}`,
        agencyId,
        siteName,
        netAmount: 50,
        totalAmount: math.totalAmount,
        commissionPercent: 10,
        commissionAmount: math.commissionAmount,
        billKind: 'purchase',
        initialDueAmount: math.initialDueAmount,
        remainingAmount: math.initialDueAmount,
        status: 'open',
      },
    })
    billIds.push(bill.id)

    const s = await snapshot()
    expect(s.asset).toBe(before.asset)
    expect(s.commission).toBe(before.commission + 5)

    const updated = await billService.update(bill.id, { commissionPercent: 20 } as UpdateBillBody, req)
    expect(updated.commissionAmount).toBe(10)
    expect(updated.isSecondary).toBe(false)
  })

  it('shows Type = HTC entries only on the Balance Sheet, as one HTC line under Loan / Advance', async () => {
    const htcSnapshot = async () => {
      const [bs, pnl] = await Promise.all([
        dashboardReportsService.getBalanceSheet(RANGE),
        dashboardReportsService.getPnl(RANGE),
      ])
      return {
        htc: bs.loansGiven.lines.find((l) => l.id === BS_HTC_LINE_ID)?.value ?? 0,
        htcName: bs.loansGiven.lines.find((l) => l.id === BS_HTC_LINE_ID)?.name,
        loansGiven: bs.loansGiven.total,
        income: pnl.totalIncome,
        expense: pnl.totalExpense,
      }
    }
    const createHtc = (operation: 'income' | 'expense', amount: number) =>
      prisma.$transaction((tx) =>
        bankEntryService.createImported(
          { operation, date: '2099-03-20', title: `HTC party ${tag}`, amount, bankId, siteId, isHtc: true },
          { tx, createdById: userId },
        ),
      )

    const before = await htcSnapshot()
    const given = await createHtc('expense', 1000)
    await createHtc('income', 400)

    const s = await htcSnapshot()
    expect(given.isHtc).toBe(true)
    expect(given.siteId).toBe(siteId)
    expect(s.htcName).toBe('HTC')
    expect(s.htc).toBe(before.htc + 600)
    expect(s.loansGiven).toBe(before.loansGiven + 600)
    expect(s.income).toBe(before.income)
    expect(s.expense).toBe(before.expense)

    await bankEntryService.remove(given.id, req)
    const after = await htcSnapshot()
    expect(after.htc).toBe(before.htc - 400)
    expect(after.expense).toBe(before.expense)
  })
})
