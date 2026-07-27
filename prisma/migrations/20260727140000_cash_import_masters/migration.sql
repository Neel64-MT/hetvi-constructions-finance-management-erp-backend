-- Site / Vendor / Employee masters (lookup for cash import) + CashEntry FKs

-- Reconcile import_jobs column name if an older misordered migration renamed skip_rules -> skipRules
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'import_jobs' AND column_name = 'skipRules'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'import_jobs' AND column_name = 'skip_rules'
  ) THEN
    ALTER TABLE "import_jobs" RENAME COLUMN "skipRules" TO "skip_rules";
  END IF;
END $$;

CREATE TABLE "sites" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sites_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sites_status_idx" ON "sites"("status");
CREATE INDEX "sites_name_idx" ON "sites"("name");
CREATE INDEX "sites_deleted_status_idx" ON "sites"("deleted_at", "status");

CREATE TABLE "vendors" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vendors_status_idx" ON "vendors"("status");
CREATE INDEX "vendors_name_idx" ON "vendors"("name");
CREATE INDEX "vendors_deleted_status_idx" ON "vendors"("deleted_at", "status");

CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "employees_status_idx" ON "employees"("status");
CREATE INDEX "employees_name_idx" ON "employees"("name");
CREATE INDEX "employees_deleted_status_idx" ON "employees"("deleted_at", "status");

ALTER TABLE "cash_entries" ADD COLUMN "site_id" UUID;
ALTER TABLE "cash_entries" ADD COLUMN "vendor_id" UUID;
ALTER TABLE "cash_entries" ADD COLUMN "payment_by_employee_id" UUID;

CREATE INDEX "cash_entries_site_id_idx" ON "cash_entries"("site_id");
CREATE INDEX "cash_entries_vendor_id_idx" ON "cash_entries"("vendor_id");
CREATE INDEX "cash_entries_payment_by_employee_id_idx" ON "cash_entries"("payment_by_employee_id");

ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_payment_by_employee_id_fkey" FOREIGN KEY ("payment_by_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
