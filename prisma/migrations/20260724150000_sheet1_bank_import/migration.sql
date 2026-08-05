-- Sheet1 bank import: multi-bank, aliases, log file, needs_bank_mapping

ALTER TYPE "import_job_status" ADD VALUE IF NOT EXISTS 'needs_bank_mapping';

ALTER TABLE "import_jobs" ALTER COLUMN "bank_id" DROP NOT NULL;

ALTER TABLE "import_jobs" DROP CONSTRAINT IF EXISTS "import_jobs_bank_id_fkey";
ALTER TABLE "import_jobs"
  ADD CONSTRAINT "import_jobs_bank_id_fkey"
  FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "import_jobs" ADD COLUMN IF NOT EXISTS "log_file_id" UUID;
ALTER TABLE "import_jobs" ADD COLUMN IF NOT EXISTS "unresolved_banks" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "import_jobs"
  ADD CONSTRAINT "import_jobs_log_file_id_fkey"
  FOREIGN KEY ("log_file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "bank_type_aliases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "alias" VARCHAR(255) NOT NULL,
    "bank_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "bank_type_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "bank_type_aliases_alias_key" ON "bank_type_aliases"("alias");
CREATE INDEX IF NOT EXISTS "bank_type_aliases_bank_id_idx" ON "bank_type_aliases"("bank_id");

ALTER TABLE "bank_type_aliases"
  ADD CONSTRAINT "bank_type_aliases_bank_id_fkey"
  FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
