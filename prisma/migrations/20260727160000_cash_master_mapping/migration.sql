-- Cash import: pause for unknown Site/Vendor/Employee mapping (like bank needs_bank_mapping)

ALTER TYPE "import_job_status" ADD VALUE IF NOT EXISTS 'needs_master_mapping';

ALTER TABLE "import_jobs" ADD COLUMN IF NOT EXISTS "unresolved_masters" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS "site_aliases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "alias" VARCHAR(255) NOT NULL,
    "site_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "site_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "site_aliases_alias_key" ON "site_aliases"("alias");
CREATE INDEX IF NOT EXISTS "site_aliases_site_id_idx" ON "site_aliases"("site_id");

ALTER TABLE "site_aliases"
  ADD CONSTRAINT "site_aliases_site_id_fkey"
  FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "vendor_aliases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "alias" VARCHAR(255) NOT NULL,
    "vendor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "vendor_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "vendor_aliases_alias_key" ON "vendor_aliases"("alias");
CREATE INDEX IF NOT EXISTS "vendor_aliases_vendor_id_idx" ON "vendor_aliases"("vendor_id");

ALTER TABLE "vendor_aliases"
  ADD CONSTRAINT "vendor_aliases_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "employee_aliases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "alias" VARCHAR(255) NOT NULL,
    "employee_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "employee_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "employee_aliases_alias_key" ON "employee_aliases"("alias");
CREATE INDEX IF NOT EXISTS "employee_aliases_employee_id_idx" ON "employee_aliases"("employee_id");

ALTER TABLE "employee_aliases"
  ADD CONSTRAINT "employee_aliases_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
