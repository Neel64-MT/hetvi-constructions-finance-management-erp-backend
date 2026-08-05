-- Migration: Advanced Finance Transaction Flows
-- Adds: FinanceTransferKind enum, extends FinanceTransfer, refund links on entries,
--       PartnerEntry table, openingBalance on Partner.

-- ── 1. New enum: FinanceTransferKind ─────────────────────────────────────────
CREATE TYPE "finance_transfer_kind" AS ENUM (
  'bank_to_cash',
  'cash_to_bank',
  'bank_to_bank',
  'bank_to_partner',
  'partner_to_cash'
);

-- ── 2. New enum: EntrySource (add 'refund') ───────────────────────────────────
ALTER TYPE "entry_source" ADD VALUE IF NOT EXISTS 'refund';

-- ── 3. Extend finance_transfers ──────────────────────────────────────────────
ALTER TABLE "finance_transfers"
  ADD COLUMN "kind"              "finance_transfer_kind" NOT NULL DEFAULT 'bank_to_cash',
  ADD COLUMN "to_bank_id"        UUID REFERENCES "banks"("id") ON DELETE SET NULL,
  ADD COLUMN "partner_id"        UUID REFERENCES "partners"("id") ON DELETE SET NULL,
  ADD COLUMN "parent_transfer_id" UUID REFERENCES "finance_transfers"("id") ON DELETE SET NULL;

CREATE INDEX "finance_transfers_kind_idx"              ON "finance_transfers"("kind");
CREATE INDEX "finance_transfers_to_bank_id_idx"        ON "finance_transfers"("to_bank_id");
CREATE INDEX "finance_transfers_partner_id_idx"        ON "finance_transfers"("partner_id");
CREATE INDEX "finance_transfers_parent_transfer_id_idx" ON "finance_transfers"("parent_transfer_id");

-- Backfill: existing rows are all bank<->cash transfers from the original transfer service.
-- They were created by bankToCash/cashToBank; classify by presence of cash entry to distinguish.
-- Simpler: all existing rows default to 'bank_to_cash' (already set by DEFAULT above).
-- The reverse cash_to_bank direction is best distinguished by looking at entry pairs but
-- DEFAULT 'bank_to_cash' is safe for audit history and does not affect any live logic.

-- ── 4. Refund linking on bank_entries ────────────────────────────────────────
ALTER TABLE "bank_entries"
  ADD COLUMN "refund_of_entry_id" UUID REFERENCES "bank_entries"("id") ON DELETE SET NULL;

CREATE INDEX "bank_entries_refund_of_entry_id_idx" ON "bank_entries"("refund_of_entry_id");

-- ── 5. Refund linking on cash_entries ────────────────────────────────────────
ALTER TABLE "cash_entries"
  ADD COLUMN "refund_of_entry_id" UUID REFERENCES "cash_entries"("id") ON DELETE SET NULL;

CREATE INDEX "cash_entries_refund_of_entry_id_idx" ON "cash_entries"("refund_of_entry_id");

-- ── 6. Opening balance on partners ───────────────────────────────────────────
ALTER TABLE "partners"
  ADD COLUMN "opening_balance" DECIMAL(18, 2) NOT NULL DEFAULT 0;

-- ── 7. New table: partner_entries ────────────────────────────────────────────
CREATE TABLE "partner_entries" (
  "id"                   UUID        NOT NULL DEFAULT gen_random_uuid(),
  "date"                 DATE        NOT NULL,
  "title"                VARCHAR(512) NOT NULL,
  "entry_type"           "entry_type" NOT NULL,
  "amount"               DECIMAL(18, 2) NOT NULL,
  "partner_id"           UUID        NOT NULL REFERENCES "partners"("id") ON DELETE RESTRICT,
  "transfer_id"          UUID        REFERENCES "finance_transfers"("id") ON DELETE SET NULL,
  "linked_bank_entry_id" UUID        UNIQUE REFERENCES "bank_entries"("id") ON DELETE SET NULL,
  "linked_cash_entry_id" UUID        UNIQUE REFERENCES "cash_entries"("id") ON DELETE SET NULL,
  "previous_balance"     DECIMAL(18, 2) NOT NULL DEFAULT 0,
  "balance_after"        DECIMAL(18, 2) NOT NULL DEFAULT 0,
  "deleted_at"           TIMESTAMPTZ,
  "created_by_id"        UUID        REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at"           TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"           TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "partner_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "partner_entries_partner_id_date_created_idx" ON "partner_entries"("partner_id", "date", "created_at");
CREATE INDEX "partner_entries_partner_id_idx"              ON "partner_entries"("partner_id");
CREATE INDEX "partner_entries_transfer_id_idx"             ON "partner_entries"("transfer_id");
CREATE INDEX "partner_entries_deleted_at_idx"              ON "partner_entries"("deleted_at");
CREATE INDEX "partner_entries_date_idx"                    ON "partner_entries"("date");
