-- Bill Inward no longer tracks Bill No, GST, TDS or a commission base: commission is always on Net Amount.
DROP INDEX IF EXISTS "bills_bill_number_active_uidx";
DROP INDEX IF EXISTS "bills_bill_number_idx";

ALTER TABLE "bills"
  DROP COLUMN IF EXISTS "bill_number",
  DROP COLUMN IF EXISTS "gst_percent",
  DROP COLUMN IF EXISTS "gst_amount",
  DROP COLUMN IF EXISTS "tds_percent",
  DROP COLUMN IF EXISTS "tds_amount",
  DROP COLUMN IF EXISTS "commission_base";

DROP TYPE IF EXISTS "commission_base";
