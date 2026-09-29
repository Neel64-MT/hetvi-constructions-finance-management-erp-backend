import 'dotenv/config'

process.env.NODE_ENV = process.env.NODE_ENV || 'test'
process.env.APP_ENV = process.env.APP_ENV || 'development'
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || 'test-secret-at-least-32-characters-long!!'
process.env.CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173'

if (!process.env.DATABASE_URL && !process.env.DB_HOST) {
  process.env.DATABASE_URL =
    'postgresql://postgres:postgres@localhost:5432/finerp_test?schema=public'
}
