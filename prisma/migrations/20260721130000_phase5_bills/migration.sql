-- CreateEnum
CREATE TYPE "bill_direction" AS ENUM ('inward', 'outward');

-- CreateEnum
CREATE TYPE "bill_kind" AS ENUM ('purchase', 'service');

-- CreateEnum
CREATE TYPE "bill_status" AS ENUM ('open', 'partial', 'closed');

-- CreateTable
CREATE TABLE "bills" (
    "id" UUID NOT NULL,
    "direction" "bill_direction" NOT NULL DEFAULT 'inward',
    "date" DATE NOT NULL,
    "bill_number" VARCHAR(128) NOT NULL,
    "reference" VARCHAR(128),
    "agency_id" UUID,
    "district_id" UUID,
    "site_name" VARCHAR(255),
    "item_name" VARCHAR(255),
    "net_amount" DECIMAL(18,2) NOT NULL,
    "gst_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "gst_amount" DECIMAL(18,2) NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL,
    "commission_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "commission_amount" DECIMAL(18,2) NOT NULL,
    "tds_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "tds_amount" DECIMAL(18,2) NOT NULL,
    "bill_kind" "bill_kind" NOT NULL,
    "initial_due_amount" DECIMAL(18,2) NOT NULL,
    "remaining_amount" DECIMAL(18,2) NOT NULL,
    "status" "bill_status" NOT NULL DEFAULT 'open',
    "notes" TEXT,
    "deleted_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_settlements" (
    "id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "title" VARCHAR(512) NOT NULL DEFAULT '',
    "amount" DECIMAL(18,2) NOT NULL,
    "mode" "payment_mode" NOT NULL,
    "bank_id" UUID,
    "notes" TEXT,
    "linked_cash_entry_id" UUID,
    "linked_bank_entry_id" UUID,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bill_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bills_direction_idx" ON "bills"("direction");

-- CreateIndex
CREATE INDEX "bills_status_idx" ON "bills"("status");

-- CreateIndex
CREATE INDEX "bills_date_idx" ON "bills"("date");

-- CreateIndex
CREATE INDEX "bills_agency_id_idx" ON "bills"("agency_id");

-- CreateIndex
CREATE INDEX "bills_district_id_idx" ON "bills"("district_id");

-- CreateIndex
CREATE INDEX "bills_deleted_at_idx" ON "bills"("deleted_at");

-- CreateIndex
CREATE INDEX "bills_bill_number_idx" ON "bills"("bill_number");

-- CreateIndex
CREATE UNIQUE INDEX "bills_bill_number_active_uidx" ON "bills"(LOWER("bill_number")) WHERE "deleted_at" IS NULL;

-- CreateIndex
CREATE INDEX "bill_settlements_bill_id_idx" ON "bill_settlements"("bill_id");

-- CreateIndex
CREATE INDEX "bill_settlements_date_idx" ON "bill_settlements"("date");

-- CreateIndex
CREATE INDEX "bill_settlements_deleted_at_idx" ON "bill_settlements"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "bill_settlements_linked_cash_entry_id_key" ON "bill_settlements"("linked_cash_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "bill_settlements_linked_bank_entry_id_key" ON "bill_settlements"("linked_bank_entry_id");

-- CreateIndex
CREATE INDEX "bank_entries_bill_id_idx" ON "bank_entries"("bill_id");

-- CreateIndex
CREATE INDEX "cash_entries_bill_id_idx" ON "cash_entries"("bill_id");

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_settlements" ADD CONSTRAINT "bill_settlements_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_settlements" ADD CONSTRAINT "bill_settlements_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "banks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_settlements" ADD CONSTRAINT "bill_settlements_linked_cash_entry_id_fkey" FOREIGN KEY ("linked_cash_entry_id") REFERENCES "cash_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_settlements" ADD CONSTRAINT "bill_settlements_linked_bank_entry_id_fkey" FOREIGN KEY ("linked_bank_entry_id") REFERENCES "bank_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_entries" ADD CONSTRAINT "bank_entries_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;
