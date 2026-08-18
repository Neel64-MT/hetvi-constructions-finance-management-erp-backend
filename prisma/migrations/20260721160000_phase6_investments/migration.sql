-- AlterEnum
ALTER TYPE "entry_source" ADD VALUE 'investment';

-- CreateEnum
CREATE TYPE "investment_status" AS ENUM ('active', 'completed', 'profit_running');

-- CreateTable
CREATE TABLE "investors" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "email" VARCHAR(255),
    "address" TEXT,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investments" (
    "id" UUID NOT NULL,
    "investor_id" UUID NOT NULL,
    "investment_amount" DECIMAL(18,2) NOT NULL,
    "tentative_deal_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "given_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "pending_amount" DECIMAL(18,2) NOT NULL,
    "profit_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "profit_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "status" "investment_status" NOT NULL DEFAULT 'active',
    "funding_mode" "payment_mode" NOT NULL,
    "bank_id" UUID,
    "notes" TEXT,
    "date" DATE NOT NULL,
    "end_date" DATE,
    "deleted_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_transactions" (
    "id" UUID NOT NULL,
    "investment_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "payment_mode" "payment_mode" NOT NULL,
    "bank_id" UUID,
    "reference_number" VARCHAR(128),
    "remarks" TEXT,
    "running_given_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "running_pending_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "running_profit_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "linked_cash_entry_id" UUID,
    "linked_bank_entry_id" UUID,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investment_transactions_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "bank_entries" ADD COLUMN "investment_id" UUID;

-- AlterTable
ALTER TABLE "cash_entries" ADD COLUMN "investment_id" UUID;

-- CreateIndex
CREATE INDEX "investors_status_idx" ON "investors"("status");

-- CreateIndex
CREATE INDEX "investors_name_idx" ON "investors"("name");

-- CreateIndex
CREATE INDEX "investors_phone_idx" ON "investors"("phone");

-- CreateIndex
CREATE INDEX "investors_deleted_at_idx" ON "investors"("deleted_at");

-- CreateIndex
CREATE INDEX "investments_investor_id_idx" ON "investments"("investor_id");

-- CreateIndex
CREATE INDEX "investments_status_idx" ON "investments"("status");

-- CreateIndex
CREATE INDEX "investments_date_idx" ON "investments"("date");

-- CreateIndex
CREATE INDEX "investments_deleted_at_idx" ON "investments"("deleted_at");

-- CreateIndex
CREATE INDEX "investment_transactions_investment_id_idx" ON "investment_transactions"("investment_id");

-- CreateIndex
CREATE INDEX "investment_transactions_date_idx" ON "investment_transactions"("date");

-- CreateIndex
CREATE INDEX "investment_transactions_deleted_at_idx" ON "investment_transactions"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "investment_transactions_linked_cash_entry_id_key" ON "investment_transactions"("linked_cash_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "investment_transactions_linked_bank_entry_id_key" ON "investment_transactions"("linked_bank_entry_id");

-- CreateIndex
CREATE INDEX "bank_entries_investment_id_idx" ON "bank_entries"("investment_id");

-- CreateIndex
CREATE INDEX "cash_entries_investment_id_idx" ON "cash_entries"("investment_id");

-- AddForeignKey
ALTER TABLE "investments" ADD CONSTRAINT "investments_investor_id_fkey" FOREIGN KEY ("investor_id") REFERENCES "investors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investments" ADD CONSTRAINT "investments_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investments" ADD CONSTRAINT "investments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_linked_cash_entry_id_fkey" FOREIGN KEY ("linked_cash_entry_id") REFERENCES "cash_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_linked_bank_entry_id_fkey" FOREIGN KEY ("linked_bank_entry_id") REFERENCES "bank_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
