import 'dotenv/config'
import { prisma } from './prisma.client.js'
import { runSeed } from './seed.js'

runSeed(prisma)
  .then(async () => {
    await prisma.$disconnect()
  })
  .catch(async (err: unknown) => {
    console.error(err)
    await prisma.$disconnect()
    process.exit(1)
  })
