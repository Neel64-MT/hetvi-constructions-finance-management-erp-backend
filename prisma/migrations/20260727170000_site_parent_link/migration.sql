-- Link child sites (e.g. Office) to a parent site/camp (e.g. Meerut).
ALTER TABLE "sites" ADD COLUMN "parent_site_id" UUID;

ALTER TABLE "sites"
  ADD CONSTRAINT "sites_parent_site_id_fkey"
  FOREIGN KEY ("parent_site_id") REFERENCES "sites"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "sites_parent_site_id_idx" ON "sites"("parent_site_id");
