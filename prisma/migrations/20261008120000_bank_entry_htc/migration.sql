-- Excel Type = HTC bank entries: shown on the Balance Sheet (Loan / Advance) only, excluded from P&L.
ALTER TABLE "bank_entries" ADD COLUMN IF NOT EXISTS "is_htc" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "bank_entries_is_htc_idx" ON "bank_entries"("is_htc");
