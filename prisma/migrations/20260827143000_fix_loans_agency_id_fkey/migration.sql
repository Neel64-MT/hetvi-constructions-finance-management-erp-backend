-- Bug: loans_agency_id_fkey incorrectly referenced vendors(id) instead of agencies(id).
-- That made every Company (Agency) loan insert fail with loans_agency_id_fkey even when
-- the agency row existed (e.g. bank import "Sera Investment").

-- Clear any agency_id values that are not real agencies (may have been vendor UUIDs).
UPDATE "loans" AS l
SET "agency_id" = NULL
WHERE l."agency_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "agencies" a WHERE a."id" = l."agency_id");

ALTER TABLE "loans" DROP CONSTRAINT IF EXISTS "loans_agency_id_fkey";

ALTER TABLE "loans"
ADD CONSTRAINT "loans_agency_id_fkey"
FOREIGN KEY ("agency_id") REFERENCES "agencies"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
