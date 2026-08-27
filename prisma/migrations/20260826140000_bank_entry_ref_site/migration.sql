-- Bank entries: optional secondary (reference) site, same pattern as cash_entries.ref_site_id
ALTER TABLE "bank_entries" ADD COLUMN IF NOT EXISTS "ref_site_id" UUID;

CREATE INDEX IF NOT EXISTS "bank_entries_ref_site_id_idx" ON "bank_entries"("ref_site_id");

ALTER TABLE "bank_entries" DROP CONSTRAINT IF EXISTS "bank_entries_ref_site_id_fkey";
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_ref_site_id_fkey" FOREIGN KEY ("ref_site_id") REFERENCES "secondary_sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;
