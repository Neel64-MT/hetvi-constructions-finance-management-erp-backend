/**
 * One-off: set company openingCashBalance to total investment capital,
 * then recalculate cash entry balance_after snapshots.
 *
 * Usage: npx tsx scripts/fix-opening-cash-to-capital.ts
 */
/// <reference types="node" />
import 'dotenv/config'
import { syncDatabaseUrlFromEnv } from '../src/config/databaseUrl.js'
import { prisma } from '../src/database/prisma.client.js'
import { SETTINGS_KEYS, DEFAULT_COMPANY_SETTINGS } from '../src/constants/settingsKeys.js'
import { companyValueSchema } from '../src/validators/setting.validator.js'
import { decimalToNumber, round2 } from '../src/shared/finance/money.js'
import {
  lockCashSettings,
  recalculateCashSnapshots,
} from '../src/services/finance/balance.service.js'
import { invalidateDashboardCache } from '../src/services/common/cache/index.js'

syncDatabaseUrlFromEnv()

async function main() {
  const capitalAgg = await prisma.investment.aggregate({
    where: { deletedAt: null },
    _sum: { investmentAmount: true },
  })
  const capital = capitalAgg._sum.investmentAmount
    ? round2(decimalToNumber(capitalAgg._sum.investmentAmount))
    : 0

  const currentRow = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEYS.COMPANY } })
  const merged = companyValueSchema.parse({
    ...DEFAULT_COMPANY_SETTINGS,
    ...((currentRow?.value as object) ?? {}),
  })
  const before = round2(Number(merged.openingCashBalance ?? 0))

  await prisma.$transaction(async (tx) => {
    await lockCashSettings(tx)
    const next = companyValueSchema.parse({
      ...merged,
      openingCashBalance: capital,
    })
    await tx.appSetting.upsert({
      where: { key: SETTINGS_KEYS.COMPANY },
      create: { key: SETTINGS_KEYS.COMPANY, value: next },
      update: { value: next },
    })
    await recalculateCashSnapshots(tx)
  })

  await invalidateDashboardCache()

  const afterRow = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEYS.COMPANY } })
  const afterValue = (afterRow?.value ?? {}) as { openingCashBalance?: number }
  const lastCash = await prisma.cashEntry.findFirst({
    where: { deletedAt: null },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    select: { balanceAfter: true },
  })

  console.log(
    JSON.stringify(
      {
        capital,
        openingCashBefore: before,
        openingCashAfter: round2(Number(afterValue.openingCashBalance ?? 0)),
        currentCashBalance: lastCash
          ? decimalToNumber(lastCash.balanceAfter)
          : round2(Number(afterValue.openingCashBalance ?? 0)),
      },
      null,
      2,
    ),
  )
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
