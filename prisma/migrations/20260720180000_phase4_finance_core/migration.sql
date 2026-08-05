-- Phase 4: Finance core ledger

CREATE TYPE "entry_type" AS ENUM ('credit', 'debit');
CREATE TYPE "flow_type" AS ENUM ('income', 'expense');
CREATE TYPE "entry_class" AS ENUM ('operating', 'movement', 'transfer', 'adjustment');
CREATE TYPE "payment_mode" AS ENUM ('bank', 'cash');
CREATE TYPE "entry_source" AS ENUM ('manual', 'bill', 'loan', 'transfer');
CREATE TYPE "capex_opex" AS ENUM ('capex', 'opex', 'other');

CREATE TABLE "finance_transfers" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "bank_id" UUID NOT NULL,
    "reference" VARCHAR(128),
    "notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_transfers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bank_entries" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "title" VARCHAR(512) NOT NULL,
    "entry_type" "entry_type" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "entry_class" "entry_class" NOT NULL,
    "flow_type" "flow_type",
    "bank_id" UUID NOT NULL,
    "category_id" UUID,
    "sub_category_id" UUID,
    "agency_id" UUID,
    "district_id" UUID,
    "reference" VARCHAR(128),
    "notes" TEXT,
    "capex_opex" "capex_opex",
    "source" "entry_source" NOT NULL DEFAULT 'manual',
    "bill_id" UUID,
    "transfer_id" UUID,
    "linked_cash_entry_id" UUID,
    "attachment_key" VARCHAR(512),
    "idempotency_key" VARCHAR(128),
    "previous_balance" DECIMAL(18,2) NOT NULL,
    "balance_after" DECIMAL(18,2) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bank_entries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cash_entries" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "title" VARCHAR(512) NOT NULL,
    "entry_type" "entry_type" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "entry_class" "entry_class" NOT NULL,
    "flow_type" "flow_type",
    "category_id" UUID,
    "sub_category_id" UUID,
    "agency_id" UUID,
    "district_id" UUID,
    "reference" VARCHAR(128),
    "notes" TEXT,
    "capex_opex" "capex_opex",
    "source" "entry_source" NOT NULL DEFAULT 'manual',
    "bill_id" UUID,
    "transfer_id" UUID,
    "linked_bank_entry_id" UUID,
    "attachment_key" VARCHAR(512),
    "idempotency_key" VARCHAR(128),
    "previous_balance" DECIMAL(18,2) NOT NULL,
    "balance_after" DECIMAL(18,2) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cash_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bank_entries_linked_cash_entry_id_key" ON "bank_entries"("linked_cash_entry_id");
CREATE UNIQUE INDEX "cash_entries_linked_bank_entry_id_key" ON "cash_entries"("linked_bank_entry_id");

CREATE INDEX "bank_entries_bank_date_created_idx" ON "bank_entries"("bank_id", "date", "created_at");
CREATE INDEX "bank_entries_date_idx" ON "bank_entries"("date");
CREATE INDEX "bank_entries_flow_type_idx" ON "bank_entries"("flow_type");
CREATE INDEX "bank_entries_category_id_idx" ON "bank_entries"("category_id");
CREATE INDEX "bank_entries_agency_id_idx" ON "bank_entries"("agency_id");
CREATE INDEX "bank_entries_district_id_idx" ON "bank_entries"("district_id");
CREATE INDEX "bank_entries_source_idx" ON "bank_entries"("source");
CREATE INDEX "bank_entries_transfer_id_idx" ON "bank_entries"("transfer_id");
CREATE INDEX "bank_entries_deleted_at_idx" ON "bank_entries"("deleted_at");

CREATE INDEX "cash_entries_date_created_idx" ON "cash_entries"("date", "created_at");
CREATE INDEX "cash_entries_date_idx" ON "cash_entries"("date");
CREATE INDEX "cash_entries_flow_type_idx" ON "cash_entries"("flow_type");
CREATE INDEX "cash_entries_category_id_idx" ON "cash_entries"("category_id");
CREATE INDEX "cash_entries_source_idx" ON "cash_entries"("source");
CREATE INDEX "cash_entries_transfer_id_idx" ON "cash_entries"("transfer_id");
CREATE INDEX "cash_entries_deleted_at_idx" ON "cash_entries"("deleted_at");

CREATE INDEX "finance_transfers_bank_id_idx" ON "finance_transfers"("bank_id");
CREATE INDEX "finance_transfers_date_idx" ON "finance_transfers"("date");

CREATE UNIQUE INDEX "bank_entries_idempotency_active_key"
  ON "bank_entries"("created_by_id", "idempotency_key")
  WHERE "deleted_at" IS NULL AND "idempotency_key" IS NOT NULL;

CREATE UNIQUE INDEX "cash_entries_idempotency_active_key"
  ON "cash_entries"("created_by_id", "idempotency_key")
  WHERE "deleted_at" IS NULL AND "idempotency_key" IS NOT NULL;

ALTER TABLE "finance_transfers" ADD CONSTRAINT "finance_transfers_bank_id_fkey"
  FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_transfers" ADD CONSTRAINT "finance_transfers_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_bank_id_fkey"
  FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_sub_category_id_fkey"
  FOREIGN KEY ("sub_category_id") REFERENCES "sub_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_agency_id_fkey"
  FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_district_id_fkey"
  FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_transfer_id_fkey"
  FOREIGN KEY ("transfer_id") REFERENCES "finance_transfers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_linked_cash_entry_id_fkey"
  FOREIGN KEY ("linked_cash_entry_id") REFERENCES "cash_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_sub_category_id_fkey"
  FOREIGN KEY ("sub_category_id") REFERENCES "sub_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_agency_id_fkey"
  FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_district_id_fkey"
  FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_transfer_id_fkey"
  FOREIGN KEY ("transfer_id") REFERENCES "finance_transfers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
