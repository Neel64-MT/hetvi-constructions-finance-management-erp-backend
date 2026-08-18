import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { syncDatabaseUrlFromEnv } from '../config/databaseUrl.js'
import { runSeed } from './seed.js'

syncDatabaseUrlFromEnv()

const prisma = new PrismaClient()

runSeed(prisma)
  .then(async () => {
    await prisma.$disconnect()
  })
  .catch(async (err: unknown) => {
    console.error(err)
    await prisma.$disconnect()
    process.exit(1)
  })
