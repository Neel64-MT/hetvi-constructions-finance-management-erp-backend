# FinERP Backend

Backend service for **FinERP ERP Finance System** — REST APIs for the React frontend ([finance-management](../finance-management)).

## Status

Phase 1 foundation: environment config, PostgreSQL/Prisma, logging, errors, validation, JWT auth, RBAC middleware.

## Tech stack

- Node.js 20+, Express, TypeScript
- PostgreSQL + Prisma
- JWT access tokens + HttpOnly refresh cookie
- Zod validation, Pino logging

## Prerequisites

- Node.js 20+
- PostgreSQL 15+

## Setup

```bash
cp .env.example .env
# Set DB_* (or DATABASE_URL) and JWT_ACCESS_SECRET (min 32 chars)

npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

**Database env:** Set `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` (optional `DB_POOL_MAX`). When all `DB_*` fields are set, they **override** `DATABASE_URL`. Server port uses `PORT` (or `APP_PORT`). Special characters in passwords are URL-encoded when building the connection string.

## Run

```bash
npm run dev
```

Server: `http://localhost:3000`  
API prefix: `/api/v1`

## Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Development with hot reload |
| `npm run build` | Compile TypeScript |
| `npm start` | Run compiled server |
| `npm run prisma:migrate` | Apply migrations (dev) |
| `npm run prisma:seed` | Seed roles, permissions, optional admin |

## Key endpoints (Phase 1)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/v1/health` | Public |
| POST | `/api/v1/auth/login` | Public |
| POST | `/api/v1/auth/signup` | Public |
| POST | `/api/v1/auth/refresh` | Refresh cookie |
| POST | `/api/v1/auth/logout` | Optional |
| GET | `/api/v1/auth/me` | Bearer JWT |
| GET | `/api/v1/auth/admin/ping` | Bearer + `admin` role |

## Documentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [DATABASE-PHASE1.md](docs/DATABASE-PHASE1.md)

## Frontend integration

The frontend data layer (`finance-management/src/data/store.ts`) can be swapped for HTTP clients calling these APIs without changing page components.
