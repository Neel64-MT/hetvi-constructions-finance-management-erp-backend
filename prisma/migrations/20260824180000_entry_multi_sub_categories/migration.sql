-- Create join tables for multiple sub categories per bank/cash entry
CREATE TABLE "bank_entry_sub_categories" (
    "bank_entry_id" UUID NOT NULL,
    "sub_category_id" UUID NOT NULL,

    CONSTRAINT "bank_entry_sub_categories_pkey" PRIMARY KEY ("bank_entry_id","sub_category_id")
);

CREATE TABLE "cash_entry_sub_categories" (
    "cash_entry_id" UUID NOT NULL,
    "sub_category_id" UUID NOT NULL,

    CONSTRAINT "cash_entry_sub_categories_pkey" PRIMARY KEY ("cash_entry_id","sub_category_id")
);

-- Backfill from existing singular FKs
INSERT INTO "bank_entry_sub_categories" ("bank_entry_id", "sub_category_id")
SELECT "id", "sub_category_id" FROM "bank_entries" WHERE "sub_category_id" IS NOT NULL;

INSERT INTO "cash_entry_sub_categories" ("cash_entry_id", "sub_category_id")
SELECT "id", "sub_category_id" FROM "cash_entries" WHERE "sub_category_id" IS NOT NULL;

-- Indexes
CREATE INDEX "bank_entry_sub_categories_sub_category_id_idx" ON "bank_entry_sub_categories"("sub_category_id");
CREATE INDEX "cash_entry_sub_categories_sub_category_id_idx" ON "cash_entry_sub_categories"("sub_category_id");

-- FKs
ALTER TABLE "bank_entry_sub_categories" ADD CONSTRAINT "bank_entry_sub_categories_bank_entry_id_fkey" FOREIGN KEY ("bank_entry_id") REFERENCES "bank_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bank_entry_sub_categories" ADD CONSTRAINT "bank_entry_sub_categories_sub_category_id_fkey" FOREIGN KEY ("sub_category_id") REFERENCES "sub_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cash_entry_sub_categories" ADD CONSTRAINT "cash_entry_sub_categories_cash_entry_id_fkey" FOREIGN KEY ("cash_entry_id") REFERENCES "cash_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cash_entry_sub_categories" ADD CONSTRAINT "cash_entry_sub_categories_sub_category_id_fkey" FOREIGN KEY ("sub_category_id") REFERENCES "sub_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Drop old singular FKs
ALTER TABLE "bank_entries" DROP CONSTRAINT IF EXISTS "bank_entries_sub_category_id_fkey";
ALTER TABLE "cash_entries" DROP CONSTRAINT IF EXISTS "cash_entries_sub_category_id_fkey";

ALTER TABLE "bank_entries" DROP COLUMN IF EXISTS "sub_category_id";
ALTER TABLE "cash_entries" DROP COLUMN IF EXISTS "sub_category_id";
