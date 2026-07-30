ALTER TABLE "loans"
ADD COLUMN "vendor_id" UUID;

CREATE INDEX "loans_vendor_id_idx" ON "loans"("vendor_id");

ALTER TABLE "loans"
ADD CONSTRAINT "loans_vendor_id_fkey"
FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
