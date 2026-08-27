-- Bank register Site column: optional main site on bank entries (from Excel Site Name on import).
ALTER TABLE "bank_entries"
  ADD COLUMN IF NOT EXISTS "site_id" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bank_entries_site_id_fkey'
  ) THEN
    ALTER TABLE "bank_entries"
      ADD CONSTRAINT "bank_entries_site_id_fkey"
      FOREIGN KEY ("site_id") REFERENCES "sites"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "bank_entries_site_id_idx" ON "bank_entries"("site_id");
