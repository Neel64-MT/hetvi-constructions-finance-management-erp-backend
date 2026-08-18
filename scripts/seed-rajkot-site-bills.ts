/**
 * One-off: create Rajkot site master and set site_name on all inward bills.
 */
import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { syncDatabaseUrlFromEnv } from '../src/config/databaseUrl.js'
import { createSite } from '../src/services/cashEntryImport/masterResolve.js'

syncDatabaseUrlFromEnv()

const prisma = new PrismaClient()
const SITE_NAME = 'Rajkot'

async function main() {
  const site = await createSite(SITE_NAME)
  const result = await prisma.bill.updateMany({
    where: {
      deletedAt: null,
      direction: 'inward',
      NOT: { siteName: { equals: SITE_NAME, mode: 'insensitive' } },
    },
    data: { siteName: SITE_NAME },
  })

  console.log(`Site: ${site.name} (${site.id})`)
  console.log(`Updated ${result.count} inward bill(s) with site_name = ${SITE_NAME}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
