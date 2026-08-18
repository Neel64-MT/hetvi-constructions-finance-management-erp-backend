-- CreateTable
CREATE TABLE "partners" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "contact_person" VARCHAR(255),
    "mobile" VARCHAR(32),
    "email" VARCHAR(255),
    "gst_number" VARCHAR(15),
    "pan_number" VARCHAR(10),
    "address" TEXT,
    "city" VARCHAR(128),
    "state" VARCHAR(128),
    "pincode" VARCHAR(16),
    "notes" TEXT,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partners_status_idx" ON "partners"("status");

-- CreateIndex
CREATE INDEX "partners_name_idx" ON "partners"("name");

-- CreateIndex
CREATE INDEX "partners_deleted_status_idx" ON "partners"("deleted_at", "status");

-- CreateIndex
CREATE UNIQUE INDEX "partners_name_active_key" ON "partners" (lower("name")) WHERE "deleted_at" IS NULL;
