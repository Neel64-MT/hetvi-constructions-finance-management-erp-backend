-- Bank Entry Excel async import

ALTER TYPE "entry_source" ADD VALUE IF NOT EXISTS 'import';

CREATE TYPE "import_job_status" AS ENUM ('queued', 'processing', 'completed', 'partial', 'failed', 'cancelled');
CREATE TYPE "import_row_status" AS ENUM ('success', 'skipped', 'failed');

CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "resource" VARCHAR(64) NOT NULL DEFAULT 'bank-entries',
    "status" "import_job_status" NOT NULL DEFAULT 'queued',
    "file_name" VARCHAR(512) NOT NULL,
    "file_id" UUID NOT NULL,
    "bank_id" UUID NOT NULL,
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "skip_rules" JSONB NOT NULL DEFAULT '{}',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "processed_rows" INTEGER NOT NULL DEFAULT 0,
    "success_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
    "percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "created_by_id" UUID,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "import_job_rows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "job_id" UUID NOT NULL,
    "excel_row" INTEGER NOT NULL,
    "status" "import_row_status" NOT NULL,
    "reason" VARCHAR(1024),
    "field" VARCHAR(128),
    "raw" JSONB NOT NULL DEFAULT '{}',
    "created_entry_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "import_job_rows_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "import_jobs"
  ADD CONSTRAINT "import_jobs_file_id_fkey"
  FOREIGN KEY ("file_id") REFERENCES "stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "import_jobs"
  ADD CONSTRAINT "import_jobs_bank_id_fkey"
  FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "import_jobs"
  ADD CONSTRAINT "import_jobs_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "import_job_rows"
  ADD CONSTRAINT "import_job_rows_job_id_fkey"
  FOREIGN KEY ("job_id") REFERENCES "import_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "import_jobs_created_by_created_idx" ON "import_jobs"("created_by_id", "created_at" DESC);
CREATE INDEX "import_jobs_status_idx" ON "import_jobs"("status");
CREATE INDEX "import_jobs_bank_status_idx" ON "import_jobs"("bank_id", "status");
CREATE INDEX "import_job_rows_job_status_idx" ON "import_job_rows"("job_id", "status");
CREATE INDEX "import_job_rows_job_excel_row_idx" ON "import_job_rows"("job_id", "excel_row");
