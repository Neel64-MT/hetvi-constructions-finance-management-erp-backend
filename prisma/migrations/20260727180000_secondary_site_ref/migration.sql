-- Secondary Site master (linked sub-sites under a main Site) + optional ref on cash entries.
CREATE TABLE "secondary_sites" (
  "id" UUID NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "site_id" UUID NOT NULL,
  "status" "entity_status" NOT NULL DEFAULT 'active',
  "deleted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "secondary_sites_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "secondary_sites"
  ADD CONSTRAINT "secondary_sites_site_id_fkey"
  FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "secondary_sites_site_id_idx" ON "secondary_sites"("site_id");
CREATE INDEX "secondary_sites_status_idx" ON "secondary_sites"("status");
CREATE INDEX "secondary_sites_deleted_status_idx" ON "secondary_sites"("deleted_at", "status");

CREATE TABLE "secondary_site_aliases" (
  "id" UUID NOT NULL,
  "alias" VARCHAR(255) NOT NULL,
  "secondary_site_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "secondary_site_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "secondary_site_aliases_alias_key" ON "secondary_site_aliases"("alias");
CREATE INDEX "secondary_site_aliases_secondary_site_id_idx" ON "secondary_site_aliases"("secondary_site_id");

ALTER TABLE "secondary_site_aliases"
  ADD CONSTRAINT "secondary_site_aliases_secondary_site_id_fkey"
  FOREIGN KEY ("secondary_site_id") REFERENCES "secondary_sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cash_entries" ADD COLUMN IF NOT EXISTS "ref_site_id" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cash_entries_ref_site_id_fkey'
  ) THEN
    ALTER TABLE "cash_entries"
      ADD CONSTRAINT "cash_entries_ref_site_id_fkey"
      FOREIGN KEY ("ref_site_id") REFERENCES "secondary_sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "cash_entries_ref_site_id_idx" ON "cash_entries"("ref_site_id");
