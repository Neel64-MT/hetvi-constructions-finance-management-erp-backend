ALTER TABLE "bank_entries"
ADD COLUMN "vendor_id" UUID;

ALTER TABLE "bank_entries"
ADD CONSTRAINT "bank_entries_vendor_id_fkey"
FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "bank_entries_vendor_id_idx"
ON "bank_entries"("vendor_id");
