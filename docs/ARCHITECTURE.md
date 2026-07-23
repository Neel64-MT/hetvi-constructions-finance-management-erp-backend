# FinERP Backend — Architecture (Phase 1)

## Overview

Layered Express + TypeScript API with Prisma (PostgreSQL). Controllers handle HTTP, services orchestrate use cases, repositories encapsulate Prisma access.

## Layers

- **Routes** — HTTP paths and middleware chains
- **Controllers** — Parse validated input, call services, shape responses
- **Services** — Auth, tokens, passwords, permissions
- **Repositories** — Parameterized Prisma queries only
- **Middleware** — Cross-cutting concerns (auth, validation, logging, errors)

## API envelope

All responses use `{ success, message, data, meta, errors }`. See `src/shared/responses/apiResponse.ts`.

## Validation

Zod schemas in `src/validators/` with reusable `validate()` middleware. Body schemas use `.strict()` to reject unknown keys.

## Authentication

- **Access token:** JWT in `Authorization: Bearer` header
- **Refresh token:** Opaque token in HttpOnly, Secure (production), SameSite=strict cookie scoped to `/api/v1/auth`
- **Passwords:** Argon2id via `argon2`

## Authorization

RBAC via `roles`, `permissions`, `user_roles`, `role_permissions`. Middleware: `requireRoles`, `requirePermissions`.

## Logging

Pino + pino-http. Passwords, cookies, and Authorization headers are redacted.

## Security

### SQL injection

- All database access uses **Prisma Client** (parameterized queries).
- Dynamic SQL string concatenation is **not permitted**.
- If raw SQL is required in the future, only `Prisma.$queryRaw` tagged templates with bound parameters are allowed.

### Other controls

- Helmet, CORS allowlist, rate limiting (stricter on `/auth`)
- Request body size limits
- Input validation and email normalization
- Refresh token and reset token values stored as SHA-256 hashes only

## Phase 2

Business modules (bank, cash, bills, masters) will be added under `src/modules/` without changing the core pipeline.

## Phase 9 — Common Features

Cross-cutting engines under `src/services/common/` (upload/storage, export, import, notifications/queue, search, activity) with routes under `src/modules/{files,exports,imports,notifications,audit-logs,activity-logs,search}/`. See [API-PHASE9-common.md](./API-PHASE9-common.md).
