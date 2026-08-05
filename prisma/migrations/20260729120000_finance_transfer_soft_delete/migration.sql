-- Soft-delete support for finance transfer masters (audit trail retention).
ALTER TABLE "finance_transfers" ADD COLUMN "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "finance_transfers" ADD COLUMN "deleted_at" TIMESTAMPTZ(6);

CREATE INDEX "finance_transfers_deleted_at_idx" ON "finance_transfers"("deleted_at");
