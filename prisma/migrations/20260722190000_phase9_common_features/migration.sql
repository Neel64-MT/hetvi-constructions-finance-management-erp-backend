-- Phase 9: Common Features

-- AlterTable: audit_logs previous/new values
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "previous_value" JSONB;
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "new_value" JSONB;

-- CreateEnum
CREATE TYPE "storage_provider" AS ENUM ('local', 's3');
CREATE TYPE "notification_channel" AS ENUM ('in_app', 'email', 'sms', 'push');
CREATE TYPE "notification_status" AS ENUM ('pending', 'sent', 'failed', 'read');
CREATE TYPE "activity_category" AS ENUM ('user', 'api', 'system');

-- CreateTable
CREATE TABLE "stored_files" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "original_name" VARCHAR(512) NOT NULL,
    "stored_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(128) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_provider" "storage_provider" NOT NULL DEFAULT 'local',
    "storage_key" VARCHAR(512) NOT NULL,
    "checksum" VARCHAR(128),
    "uploaded_by_id" UUID,
    "module" VARCHAR(64),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_templates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(128) NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "subject" VARCHAR(512),
    "body_template" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "template_key" VARCHAR(128),
    "title" VARCHAR(512) NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" "notification_status" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "scheduled_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "activity_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_user_id" UUID,
    "category" "activity_category" NOT NULL,
    "action" VARCHAR(128) NOT NULL,
    "module" VARCHAR(64),
    "resource_type" VARCHAR(128),
    "resource_id" UUID,
    "message" VARCHAR(1024) NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(512),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE INDEX "stored_files_uploaded_by_idx" ON "stored_files"("uploaded_by_id");
CREATE INDEX "stored_files_storage_key_idx" ON "stored_files"("storage_key");
CREATE INDEX "stored_files_deleted_at_idx" ON "stored_files"("deleted_at");

CREATE UNIQUE INDEX "notification_templates_key_key" ON "notification_templates"("key");

CREATE INDEX "notifications_user_created_idx" ON "notifications"("user_id", "created_at" DESC);
CREATE INDEX "notifications_status_idx" ON "notifications"("status");
CREATE INDEX "notifications_channel_idx" ON "notifications"("channel");

CREATE INDEX "activity_logs_created_at_idx" ON "activity_logs"("created_at" DESC);
CREATE INDEX "activity_logs_actor_created_idx" ON "activity_logs"("actor_user_id", "created_at");
CREATE INDEX "activity_logs_category_created_idx" ON "activity_logs"("category", "created_at");

-- ForeignKeys
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
