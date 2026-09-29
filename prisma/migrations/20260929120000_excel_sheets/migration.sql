-- Excel Sheet module: spreadsheets, per-user access, sheets, sparse cells, change batches.
-- Written idempotently (IF NOT EXISTS / guarded DO blocks) so it can be applied safely
-- even if it was executed manually before being recorded in _prisma_migrations.
-- All foreign keys from this module point outward (users) or inward within the module;
-- no existing ERP table references these tables.

DO $$ BEGIN
  CREATE TYPE "spreadsheet_role" AS ENUM ('owner', 'editor', 'viewer');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "spreadsheet_cell_type" AS ENUM ('text', 'number', 'boolean', 'date', 'formula', 'error');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "spreadsheets" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "owner_id" UUID NOT NULL,
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "spreadsheets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "spreadsheet_access" (
    "spreadsheet_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "spreadsheet_role" NOT NULL,
    "granted_by_id" UUID,
    "last_opened_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "spreadsheet_access_pkey" PRIMARY KEY ("spreadsheet_id","user_id")
);

CREATE TABLE IF NOT EXISTS "spreadsheet_sheets" (
    "id" UUID NOT NULL,
    "spreadsheet_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "row_count" INTEGER NOT NULL DEFAULT 1000,
    "column_count" INTEGER NOT NULL DEFAULT 26,
    "frozen_rows" INTEGER NOT NULL DEFAULT 0,
    "frozen_cols" INTEGER NOT NULL DEFAULT 0,
    "column_widths" JSONB NOT NULL DEFAULT '{}',
    "row_heights" JSONB NOT NULL DEFAULT '{}',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "structure_version" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "spreadsheet_sheets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "spreadsheet_cells" (
    "sheet_id" UUID NOT NULL,
    "row_index" INTEGER NOT NULL,
    "col_index" INTEGER NOT NULL,
    "value_type" "spreadsheet_cell_type",
    "text_value" TEXT,
    "number_value" DOUBLE PRECISION,
    "bool_value" BOOLEAN,
    "date_value" TIMESTAMPTZ(6),
    "formula" TEXT,
    "format" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_revision" INTEGER NOT NULL DEFAULT 0,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spreadsheet_cells_pkey" PRIMARY KEY ("sheet_id","row_index","col_index")
);

CREATE TABLE IF NOT EXISTS "spreadsheet_change_batches" (
    "id" UUID NOT NULL,
    "sheet_id" UUID NOT NULL,
    "user_id" UUID,
    "client_batch_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "op_type" VARCHAR(32) NOT NULL,
    "cells" JSONB NOT NULL DEFAULT '[]',
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spreadsheet_change_batches_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "spreadsheets_owner_deleted_idx" ON "spreadsheets"("owner_id", "deleted_at");
CREATE INDEX IF NOT EXISTS "spreadsheets_deleted_updated_idx" ON "spreadsheets"("deleted_at", "updated_at" DESC);
CREATE INDEX IF NOT EXISTS "spreadsheet_access_user_opened_idx" ON "spreadsheet_access"("user_id", "last_opened_at" DESC);
CREATE INDEX IF NOT EXISTS "spreadsheet_sheets_spreadsheet_position_idx" ON "spreadsheet_sheets"("spreadsheet_id", "position");
CREATE INDEX IF NOT EXISTS "spreadsheet_change_batches_sheet_revision_idx" ON "spreadsheet_change_batches"("sheet_id", "revision");
CREATE UNIQUE INDEX IF NOT EXISTS "spreadsheet_change_batches_sheet_client_key" ON "spreadsheet_change_batches"("sheet_id", "client_batch_id");

-- Sheet names are unique (case-insensitive) within a spreadsheet.
CREATE UNIQUE INDEX IF NOT EXISTS "spreadsheet_sheets_spreadsheet_name_key"
  ON "spreadsheet_sheets"("spreadsheet_id", lower("name"));

DO $$ BEGIN
  ALTER TABLE "spreadsheets" ADD CONSTRAINT "spreadsheets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "spreadsheets" ADD CONSTRAINT "spreadsheets_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "spreadsheet_access" ADD CONSTRAINT "spreadsheet_access_spreadsheet_id_fkey" FOREIGN KEY ("spreadsheet_id") REFERENCES "spreadsheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "spreadsheet_access" ADD CONSTRAINT "spreadsheet_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "spreadsheet_access" ADD CONSTRAINT "spreadsheet_access_granted_by_id_fkey" FOREIGN KEY ("granted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "spreadsheet_sheets" ADD CONSTRAINT "spreadsheet_sheets_spreadsheet_id_fkey" FOREIGN KEY ("spreadsheet_id") REFERENCES "spreadsheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "spreadsheet_cells" ADD CONSTRAINT "spreadsheet_cells_sheet_id_fkey" FOREIGN KEY ("sheet_id") REFERENCES "spreadsheet_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "spreadsheet_change_batches" ADD CONSTRAINT "spreadsheet_change_batches_sheet_id_fkey" FOREIGN KEY ("sheet_id") REFERENCES "spreadsheet_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
