# FinERP Backend

Backend service for **FinERP ERP Finance System**.

This backend will provide REST APIs for the React frontend and replace the current `localStorage`-based data layer with a centralized database.

## Planned Features

- User authentication and authorization
- CRUD APIs for:
  - Banks
  - Cash
  - Bill Management (Inward & Outward)
  - Masters
    - Banks
    - Vendors
    - Employees
    - Sites
    - Items
    - Categories
- Dashboard statistics
- Bill settlement processing
- Excel import/export APIs
- Role-based access control
- Data validation
- Database persistence

## Tech Stack

- Node.js
- Express.js
- TypeScript
- PostgreSQL (planned)
- Prisma ORM (planned)
- JWT Authentication

## Project Structure

```text
src/
├── controllers/
├── routes/
├── services/
├── middleware/
├── models/
├── utils/
├── config/
└── app.ts
```

## API Modules

- Authentication
- Dashboard
- Manage Bank
- Manage Cash
- Bill Inward
- Bill Outward
- Masters
- Settings

## Getting Started

```bash
npm install
npm run dev
```

The server will start on:

```
http://localhost:3000
```

## Frontend Integration

The frontend currently stores data using `localStorage`. Once this backend is complete, the frontend can be updated to consume these REST APIs without changing the overall application flow.

## Status

🚧 Backend is currently under development.