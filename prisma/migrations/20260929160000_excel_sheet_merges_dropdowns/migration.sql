-- Excel Sheet module: merged cells and dropdown (list validation) rules per sheet.
-- Idempotent so it can be applied safely even if it was executed manually first.

ALTER TABLE "spreadsheet_sheets" ADD COLUMN IF NOT EXISTS "merges" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "spreadsheet_sheets" ADD COLUMN IF NOT EXISTS "validations" JSONB NOT NULL DEFAULT '[]';
