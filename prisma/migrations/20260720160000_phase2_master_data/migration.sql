-- AlterTable
ALTER TABLE "roles" ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX "roles_is_active_idx" ON "roles"("is_active");

-- AlterTable
ALTER TABLE "users" ADD COLUMN "phone" VARCHAR(32),
ADD COLUMN "district_id" UUID,
ADD COLUMN "agency_id" UUID;

-- CreateIndex
CREATE INDEX "users_district_id_idx" ON "users"("district_id");

-- CreateIndex
CREATE INDEX "users_agency_id_idx" ON "users"("agency_id");

-- CreateTable
CREATE TABLE "districts" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "districts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agencies" (
    "id" UUID NOT NULL,
    "district_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "agencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sub_categories" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "status" "entity_status" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sub_categories_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "banks" ADD COLUMN "account_name" VARCHAR(255) NOT NULL DEFAULT '',
ADD COLUMN "deleted_at" TIMESTAMPTZ(6);

-- DropIndex
DROP INDEX "banks_name_key";

-- CreateIndex
CREATE INDEX "districts_status_idx" ON "districts"("status");

-- CreateIndex
CREATE INDEX "districts_name_idx" ON "districts"("name");

-- CreateIndex
CREATE INDEX "agencies_district_id_idx" ON "agencies"("district_id");

-- CreateIndex
CREATE INDEX "agencies_status_idx" ON "agencies"("status");

-- CreateIndex
CREATE INDEX "categories_status_idx" ON "categories"("status");

-- CreateIndex
CREATE INDEX "categories_name_idx" ON "categories"("name");

-- CreateIndex
CREATE INDEX "sub_categories_category_id_idx" ON "sub_categories"("category_id");

-- CreateIndex
CREATE INDEX "sub_categories_status_idx" ON "sub_categories"("status");

-- Partial unique indexes (active rows only)
CREATE UNIQUE INDEX "districts_name_active_key" ON "districts" (lower("name")) WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX "agencies_district_name_active_key" ON "agencies" ("district_id", lower("name")) WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX "categories_name_active_key" ON "categories" (lower("name")) WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX "sub_categories_category_name_active_key" ON "sub_categories" ("category_id", lower("name")) WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX "banks_name_active_key" ON "banks" (lower("name")) WHERE "deleted_at" IS NULL;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agencies" ADD CONSTRAINT "agencies_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_categories" ADD CONSTRAINT "sub_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
