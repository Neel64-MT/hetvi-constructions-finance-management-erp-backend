-- CreateEnum
CREATE TYPE "loan_type" AS ENUM ('taken', 'given');

-- CreateEnum
CREATE TYPE "loan_party_type" AS ENUM ('bank', 'individual', 'company');

-- CreateEnum
CREATE TYPE "interest_type" AS ENUM ('none', 'simple', 'compound');

-- CreateEnum
CREATE TYPE "emi_frequency" AS ENUM ('none', 'monthly', 'quarterly', 'yearly');

-- CreateEnum
CREATE TYPE "loan_status" AS ENUM ('active', 'closed', 'cancelled');

-- CreateTable
CREATE TABLE "loans" (
    "id" UUID NOT NULL,
    "loan_type" "loan_type" NOT NULL,
    "party_type" "loan_party_type" NOT NULL,
    "lender_bank_id" UUID,
    "agency_id" UUID,
    "title" VARCHAR(512) NOT NULL,
    "principal_amount" DECIMAL(18,2) NOT NULL,
    "interest_type" "interest_type" NOT NULL DEFAULT 'none',
    "interest_rate" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "loan_date" DATE NOT NULL,
    "due_date" DATE,
    "emi_frequency" "emi_frequency" NOT NULL DEFAULT 'none',
    "status" "loan_status" NOT NULL DEFAULT 'active',
    "reference_number" VARCHAR(128),
    "notes" TEXT,
    "funding_mode" "payment_mode" NOT NULL,
    "funding_bank_id" UUID,
    "total_principal_paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_interest_paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "outstanding_principal" DECIMAL(18,2) NOT NULL,
    "outstanding_interest" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_outstanding" DECIMAL(18,2) NOT NULL,
    "linked_cash_entry_id" UUID,
    "linked_bank_entry_id" UUID,
    "deleted_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_repayments" (
    "id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "repayment_date" DATE NOT NULL,
    "paid_amount" DECIMAL(18,2) NOT NULL,
    "principal_paid" DECIMAL(18,2) NOT NULL,
    "interest_paid" DECIMAL(18,2) NOT NULL,
    "payment_mode" "payment_mode" NOT NULL,
    "bank_id" UUID,
    "reference_number" VARCHAR(128),
    "remarks" TEXT,
    "running_outstanding_principal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "running_outstanding_interest" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "running_total_outstanding" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "linked_cash_entry_id" UUID,
    "linked_bank_entry_id" UUID,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "loan_repayments_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "bank_entries" ADD COLUMN "loan_id" UUID;

-- AlterTable
ALTER TABLE "cash_entries" ADD COLUMN "loan_id" UUID;

-- CreateIndex
CREATE INDEX "loans_loan_type_idx" ON "loans"("loan_type");

-- CreateIndex
CREATE INDEX "loans_party_type_idx" ON "loans"("party_type");

-- CreateIndex
CREATE INDEX "loans_status_idx" ON "loans"("status");

-- CreateIndex
CREATE INDEX "loans_loan_date_idx" ON "loans"("loan_date");

-- CreateIndex
CREATE INDEX "loans_agency_id_idx" ON "loans"("agency_id");

-- CreateIndex
CREATE INDEX "loans_lender_bank_id_idx" ON "loans"("lender_bank_id");

-- CreateIndex
CREATE INDEX "loans_reference_number_idx" ON "loans"("reference_number");

-- CreateIndex
CREATE INDEX "loans_deleted_at_idx" ON "loans"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "loans_linked_cash_entry_id_key" ON "loans"("linked_cash_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "loans_linked_bank_entry_id_key" ON "loans"("linked_bank_entry_id");

-- CreateIndex
CREATE INDEX "loan_repayments_loan_id_idx" ON "loan_repayments"("loan_id");

-- CreateIndex
CREATE INDEX "loan_repayments_repayment_date_idx" ON "loan_repayments"("repayment_date");

-- CreateIndex
CREATE INDEX "loan_repayments_deleted_at_idx" ON "loan_repayments"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "loan_repayments_linked_cash_entry_id_key" ON "loan_repayments"("linked_cash_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "loan_repayments_linked_bank_entry_id_key" ON "loan_repayments"("linked_bank_entry_id");

-- CreateIndex
CREATE INDEX "bank_entries_loan_id_idx" ON "bank_entries"("loan_id");

-- CreateIndex
CREATE INDEX "cash_entries_loan_id_idx" ON "cash_entries"("loan_id");

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_lender_bank_id_fkey" FOREIGN KEY ("lender_bank_id") REFERENCES "banks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_funding_bank_id_fkey" FOREIGN KEY ("funding_bank_id") REFERENCES "banks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_linked_cash_entry_id_fkey" FOREIGN KEY ("linked_cash_entry_id") REFERENCES "cash_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_linked_bank_entry_id_fkey" FOREIGN KEY ("linked_bank_entry_id") REFERENCES "bank_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_linked_cash_entry_id_fkey" FOREIGN KEY ("linked_cash_entry_id") REFERENCES "cash_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_linked_bank_entry_id_fkey" FOREIGN KEY ("linked_bank_entry_id") REFERENCES "bank_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
