-- Restore UUID defaults removed by a misordered earlier migration on some databases.

ALTER TABLE "import_jobs" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "import_job_rows" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "bank_type_aliases" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
