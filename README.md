# FinERP Backend

Backend service for **FinERP ERP Finance System** — REST APIs for the React frontend.

## Status

Phases 1–9 domain + common features complete. **Phase 10** adds production readiness (caching, optional Redis/BullMQ, metrics, tests, DB/API optimizations). **Phase 11** hardens security (auth, authz, rate limits, uploads, headers, audit). See [docs/PHASE10-production.md](docs/PHASE10-production.md) and [docs/PHASE11-security.md](docs/PHASE11-security.md).

## Tech stack

- Node.js 20+, Express, TypeScript
- PostgreSQL + Prisma
- JWT access tokens + HttpOnly refresh cookie
- Zod validation, Pino logging
- Optional Redis (`REDIS_URL`) for cache, rate limits, and BullMQ jobs

## Prerequisites

- Node.js 20+
- PostgreSQL 15+
- Redis (optional; required for multi-instance production)

## Setup

```bash
cp .env.example .env
# Set DB_* (or DATABASE_URL), JWT_ACCESS_SECRET (min 32 chars), APP_ENV

npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

**Database env:** Set `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` (optional `DB_POOL_MAX`). When all `DB_*` fields are set, they **override** `DATABASE_URL`. Server port uses `PORT` (or `APP_PORT`).

**App env:** `APP_ENV` is `development | staging | production` (separate from `NODE_ENV`). Staging/production enforce strong JWT, non-wildcard CORS, and secure cookies.

## Run

```bash
npm run dev
```

Production:

```bash
npm run build
npm run prisma:migrate:deploy
npm start
```

Server (PM2 + Nginx reverse proxy): see [docs/DEPLOY-pm2-nginx.md](docs/DEPLOY-pm2-nginx.md).

## Tests

```bash
npm test
```

## Health

- `GET /api/v1/health/live` — liveness
- `GET /api/v1/health` — readiness (DB)
- `GET /api/v1/health/diagnostics` — gated diagnostics
- `GET /api/v1/health/metrics` — Prometheus text (gated)

## Docs

- [ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [DEPLOY-pm2-nginx.md](docs/DEPLOY-pm2-nginx.md)
- [PHASE11-security.md](docs/PHASE11-security.md)
- [PHASE10-production.md](docs/PHASE10-production.md)
- [PHASE10-frontend-adoption.md](docs/PHASE10-frontend-adoption.md)
- [API-PHASE9-common.md](docs/API-PHASE9-common.md)
