-- Secondary bills (bank import Type = Second/Secondary) → Balance Sheet "Secondary Asset".
ALTER TABLE "bills" ADD COLUMN IF NOT EXISTS "is_secondary" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "bills" ADD COLUMN IF NOT EXISTS "secondary_bank_entry_id" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "bills_secondary_bank_entry_id_key" ON "bills"("secondary_bank_entry_id");
CREATE INDEX IF NOT EXISTS "bills_is_secondary_idx" ON "bills"("is_secondary");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bills_secondary_bank_entry_id_fkey') THEN
    ALTER TABLE "bills"
      ADD CONSTRAINT "bills_secondary_bank_entry_id_fkey"
      FOREIGN KEY ("secondary_bank_entry_id") REFERENCES "bank_entries"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Existing secondary bills were only identifiable by their generated bill number.
UPDATE "bills" SET "is_secondary" = true
WHERE "bill_number" LIKE 'BNK-SEC-%' AND "is_secondary" = false;

-- Best-effort link to the imported bank expense: only unambiguous one-to-one matches.
WITH candidates AS (
  SELECT b."id" AS bill_id, e."id" AS entry_id
  FROM "bills" b
  JOIN "bank_entries" e
    ON e."deleted_at" IS NULL
   AND e."source" = 'import'
   AND e."ref_site_id" IS NOT NULL
   AND e."entry_type" = 'debit'
   AND e."date" = b."date"
   AND e."amount" = b."net_amount"
   AND e."agency_id" IS NOT DISTINCT FROM b."agency_id"
  WHERE b."is_secondary" = true
    AND b."deleted_at" IS NULL
    AND b."secondary_bank_entry_id" IS NULL
),
single_bill AS (
  SELECT bill_id FROM candidates GROUP BY bill_id HAVING count(*) = 1
),
single_entry AS (
  SELECT entry_id FROM candidates GROUP BY entry_id HAVING count(*) = 1
)
UPDATE "bills" b
SET "secondary_bank_entry_id" = c.entry_id
FROM candidates c
WHERE c.bill_id = b."id"
  AND c.bill_id IN (SELECT bill_id FROM single_bill)
  AND c.entry_id IN (SELECT entry_id FROM single_entry)
  AND NOT EXISTS (SELECT 1 FROM "bills" x WHERE x."secondary_bank_entry_id" = c.entry_id);

-- Commission on Net Amount: with GST 0 and TDS 0 both bases give identical stored amounts.
UPDATE "bills" SET "commission_base" = 'net'
WHERE "is_secondary" = true
  AND "commission_base" <> 'net'
  AND "gst_percent" = 0
  AND "tds_percent" = 0;
