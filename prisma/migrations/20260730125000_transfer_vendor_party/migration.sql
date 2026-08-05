ALTER TABLE "finance_transfers"
ADD COLUMN "vendor_id" UUID;

ALTER TABLE "finance_transfers"
ADD CONSTRAINT "finance_transfers_vendor_id_fkey"
FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "finance_transfers_vendor_id_idx"
ON "finance_transfers"("vendor_id");
