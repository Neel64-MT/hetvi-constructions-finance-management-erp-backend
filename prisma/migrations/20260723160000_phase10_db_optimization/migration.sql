-- Phase 10: indexes and partial unique constraints for production readiness

-- Auth FK reverse lookups
CREATE INDEX IF NOT EXISTS "user_roles_role_id_idx" ON "user_roles"("role_id");
CREATE INDEX IF NOT EXISTS "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- Soft-delete-aware master list indexes
CREATE INDEX IF NOT EXISTS "districts_deleted_status_idx" ON "districts"("deleted_at", "status");
CREATE INDEX IF NOT EXISTS "agencies_deleted_status_idx" ON "agencies"("deleted_at", "status");
CREATE INDEX IF NOT EXISTS "categories_deleted_status_idx" ON "categories"("deleted_at", "status");
CREATE INDEX IF NOT EXISTS "sub_categories_deleted_status_idx" ON "sub_categories"("deleted_at", "status");
CREATE INDEX IF NOT EXISTS "banks_deleted_status_idx" ON "banks"("deleted_at", "status");

-- Ledger list / filter indexes
CREATE INDEX IF NOT EXISTS "bank_entries_deleted_date_idx" ON "bank_entries"("deleted_at", "date");
CREATE INDEX IF NOT EXISTS "bank_entries_deleted_bank_date_idx" ON "bank_entries"("deleted_at", "bank_id", "date");
CREATE INDEX IF NOT EXISTS "bank_entries_created_by_idempotency_idx" ON "bank_entries"("created_by_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "cash_entries_deleted_date_idx" ON "cash_entries"("deleted_at", "date");
CREATE INDEX IF NOT EXISTS "cash_entries_created_by_idempotency_idx" ON "cash_entries"("created_by_id", "idempotency_key");

-- Notifications unread / status filters
CREATE INDEX IF NOT EXISTS "notifications_user_status_created_idx" ON "notifications"("user_id", "status", "created_at");

-- Partial unique: bank account numbers among active (non-deleted) rows
CREATE UNIQUE INDEX IF NOT EXISTS "banks_account_number_active_uidx"
  ON "banks"("account_number")
  WHERE "deleted_at" IS NULL;

-- Partial unique: idempotency keys per creator among active ledger rows
CREATE UNIQUE INDEX IF NOT EXISTS "bank_entries_idempotency_active_uidx"
  ON "bank_entries"("created_by_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL AND "created_by_id" IS NOT NULL AND "deleted_at" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "cash_entries_idempotency_active_uidx"
  ON "cash_entries"("created_by_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL AND "created_by_id" IS NOT NULL AND "deleted_at" IS NULL;
