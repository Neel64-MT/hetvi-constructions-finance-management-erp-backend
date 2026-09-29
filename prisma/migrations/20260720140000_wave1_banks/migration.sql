-- Wave 1: Bank master (vertical slice)
CREATE TYPE "entity_status" AS ENUM ('active', 'inactive');

CREATE TABLE "banks" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "account_number" VARCHAR(64) NOT NULL,
    "ifsc" VARCHAR(16) NOT NULL,
    "branch_address" TEXT NOT NULL DEFAULT '',
    "opening_balance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cc_limit" DECIMAL(18,2),
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "banks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "banks_name_key" ON "banks"("name");
CREATE INDEX "banks_status_idx" ON "banks"("status");
