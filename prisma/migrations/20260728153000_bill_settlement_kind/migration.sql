-- CreateEnum
CREATE TYPE "bill_settlement_kind" AS ENUM ('paid', 'received');

-- AlterTable
ALTER TABLE "bill_settlements" ADD COLUMN "settlement_kind" "bill_settlement_kind";
