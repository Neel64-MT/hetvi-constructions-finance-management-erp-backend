import { BillStatus } from '@prisma/client'
import { logger } from '../config/logger.js'
import { prisma } from '../database/prisma.client.js'
import { billRepository } from '../repositories/bill.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { decimalToNumber, round2 } from '../shared/finance/money.js'
import { getCurrentCashBalance } from './finance/balance.service.js'
import { openingBalanceService } from './openingBalance.service.js'

const OPEN_BILL_STATUSES: BillStatus[] = [BillStatus.open, BillStatus.partial]

function sumRemaining(value: { toNumber(): number } | null | undefined): number {
  return value ? round2(decimalToNumber(value)) : 0
}

export class DashboardService {
  async getSummary() {
    logger.debug('Dashboard summary requested')

    const [balances, totalCashBalance, cashEntryCount, inwardAgg] = await Promise.all([
      openingBalanceService.getSummary(),
      prisma.$transaction(async (tx) => round2(await getCurrentCashBalance(tx))),
      cashEntryRepository.count(),
      billRepository.aggregateSums({
        direction: 'inward',
        status: { in: OPEN_BILL_STATUSES },
      }),
    ])

    const totalBankBalance = round2(
      balances.banks.reduce((sum, row) => sum + row.currentBalance, 0),
    )

    return {
      totalBankBalance,
      bankAccountCount: balances.banks.length,
      totalCashBalance,
      cashEntryCount,
      openBillReceivable: sumRemaining(inwardAgg._sum.remainingAmount),
      openReceivableCount: inwardAgg._count._all,
    }
  }
}

export const dashboardService = new DashboardService()
