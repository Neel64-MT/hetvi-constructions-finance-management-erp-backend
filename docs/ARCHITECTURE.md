# FinERP Backend — Architecture

## Overview

Layered Express + TypeScript API with Prisma (PostgreSQL). Controllers handle HTTP, services orchestrate use cases, repositories encapsulate Prisma access.

## Layers

- **Routes** — HTTP paths and middleware chains
- **Controllers** — Parse validated input, call services, shape responses
- **Services** — Auth, tokens, passwords, permissions, domain + common engines
- **Repositories** — Parameterized Prisma queries only
- **Middleware** — Cross-cutting concerns (auth, validation, logging, errors, metrics)

## API envelope

All responses use `{ success, message, data, meta, errors }`. See `src/shared/responses/apiResponse.ts`.

## Validation

Zod schemas in `src/validators/` with reusable `validate()` middleware. Body schemas use `.strict()` to reject unknown keys.

## Authentication

- **Access token:** JWT in `Authorization: Bearer` header
- **Refresh token:** Opaque token in HttpOnly, Secure (staging/production via `APP_ENV`), SameSite=strict cookie scoped to `/api/v1/auth`
- **Passwords:** Argon2id via `argon2`
- **Session cache:** Short-lived user session cache after JWT verify (invalidated on logout / user mutation)

## Authorization

RBAC via `roles`, `permissions`, `user_roles`, `role_permissions`. Middleware: `requireRoles`, `requirePermissions`. Permission lists cached with TTL.

## Logging & metrics

Pino + pino-http (passwords/cookies/Authorization redacted). Optional Prometheus text at `GET /health/metrics`. Liveness: `GET /health/live`. Readiness: `GET /health`.

## Security

### SQL injection

- All database access uses **Prisma Client** (parameterized queries).
- Dynamic SQL string concatenation is **not permitted**.
- Raw SQL only via `Prisma.$queryRaw` / `$executeRaw` tagged templates with bound parameters.

### Other controls

- Helmet, CORS allowlist, rate limiting (Redis store when `REDIS_URL` set; stricter on `/auth`)
- Request body size limits; upload MIME + magic-byte checks
- Input validation and email normalization
- Refresh token and reset token values stored as SHA-256 hashes only
- `APP_ENV` staging/production guards (JWT strength, CORS, secure cookies)

## Caching & queues

- `CacheProvider`: in-memory or Redis (`REDIS_URL`)
- `JobQueue`: in-process or BullMQ when Redis is configured
- Used for notifications; reserved job types for email/import/export

## Phase history

- **Phases 1–8:** Auth, masters, finance, bills, investments, loans, dashboard
- **Phase 9:** Common features (files, export/import, notifications, audit/activity, search) — see [API-PHASE9-common.md](./API-PHASE9-common.md)
- **Phase 10:** Optimization & production readiness — see [PHASE10-production.md](./PHASE10-production.md) and [PHASE10-frontend-adoption.md](./PHASE10-frontend-adoption.md)
