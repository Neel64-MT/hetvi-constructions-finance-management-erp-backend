BEGIN;

ALTER TABLE "bank_entries"
ADD COLUMN "refundApply" BOOLEAN NOT NULL DEFAULT false;

UPDATE "bank_entries"
SET "refundApply" = true;

ALTER TABLE "cash_entries"
ADD COLUMN "refundApply" BOOLEAN NOT NULL DEFAULT false;

UPDATE "cash_entries"
SET "refundApply" = true;

COMMIT;
