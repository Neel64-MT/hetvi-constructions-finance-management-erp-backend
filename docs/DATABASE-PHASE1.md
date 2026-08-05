# FinERP — Phase 1 Database Design

Phase 1 covers authentication, RBAC, audit, and application settings only. Business domain tables (bank, cash, bills, masters, etc.) are deferred to Phase 2.

## ERD (Phase 1)

```
users ──┬──< user_roles >── roles ──┬──< role_permissions >── permissions
        ├──< refresh_tokens
        ├──< password_reset_tokens
        └──< audit_logs (actor)

app_settings (standalone key/value)
```

## Tables

### users

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | `@default(uuid())` |
| email | VARCHAR | Normalized to lowercase in application layer |
| name | VARCHAR | |
| password_hash | VARCHAR | Argon2id; never exposed |
| is_active | BOOLEAN | Default true |
| email_verified_at | TIMESTAMPTZ | Nullable |
| last_login_at | TIMESTAMPTZ | Nullable |
| deleted_at | TIMESTAMPTZ | Soft delete |
| created_at | TIMESTAMPTZ | |
| updated_at | TIMESTAMPTZ | |

**Indexes:** Partial unique on `lower(email)` where `deleted_at IS NULL`; index on `is_active` where `deleted_at IS NULL`.

### roles

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| code | VARCHAR UK | e.g. `admin`, `user` |
| name | VARCHAR | |
| description | TEXT | Nullable |
| is_system | BOOLEAN | Prevents accidental deletion of seed roles |
| deleted_at | TIMESTAMPTZ | Soft delete |
| created_at, updated_at | TIMESTAMPTZ | |

### permissions

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| code | VARCHAR UK | e.g. `settings:read` |
| name | VARCHAR | |
| module | VARCHAR | Grouping label |
| description | TEXT | Nullable |
| created_at, updated_at | TIMESTAMPTZ | |

### user_roles

Composite PK `(user_id, role_id)`. FK to users and roles. `created_at`.

### role_permissions

Composite PK `(role_id, permission_id)`. FK to roles and permissions. `created_at`.

### refresh_tokens

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| user_id | UUID FK | |
| token_hash | VARCHAR UK | SHA-256 of opaque token |
| expires_at | TIMESTAMPTZ | |
| revoked_at | TIMESTAMPTZ | Nullable |
| replaced_by_token_id | UUID | Nullable; rotation chain |
| ip_address | VARCHAR | Nullable |
| user_agent | VARCHAR | Nullable |
| created_at | TIMESTAMPTZ | |

**Indexes:** `(user_id, revoked_at)`, `(expires_at)`.

### password_reset_tokens

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| user_id | UUID FK | |
| token_hash | VARCHAR UK | |
| expires_at | TIMESTAMPTZ | |
| used_at | TIMESTAMPTZ | Nullable |
| created_at | TIMESTAMPTZ | |

**Indexes:** `(user_id, used_at)`, `(expires_at)`.

### audit_logs

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| actor_user_id | UUID FK | Nullable for system |
| action | VARCHAR | e.g. `auth.login` |
| resource_type | VARCHAR | |
| resource_id | UUID | Nullable |
| metadata | JSONB | |
| ip_address | VARCHAR | Nullable |
| user_agent | VARCHAR | Nullable |
| created_at | TIMESTAMPTZ | |

**Indexes:** `(created_at DESC)`, `(actor_user_id, created_at)`, `(resource_type, resource_id)`.

### app_settings

| Column | Type | Notes |
|--------|------|-------|
| key | VARCHAR PK | |
| value | JSONB | |
| updated_at | TIMESTAMPTZ | |

## Seed data

**Roles:** `admin`, `user` (system roles).

**Permissions:**

- `auth:manage`
- `settings:read`
- `settings:write`

**Role assignments:**

- `admin` → all permissions
- `user` → `settings:read`

**Admin user (development):** Created when `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` are set in environment during `prisma db seed`.

## Phase 2 pointer

Domain persistence will align with [ERP_COMPLETE_PLAN.md §10](../../finance-management/ERP_COMPLETE_PLAN.md) and [types.ts](../../finance-management/src/types.ts): banks, categories, sites, employees, vendors, items, bank/cash entries, bills, settlements, plus frontend extensions (investors, loans). Those tables are not part of Phase 1 migrations.
