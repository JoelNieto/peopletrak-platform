import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: [
    './packages/db/src/lib/schema.ts',
    './packages/db/src/lib/auth-schema.ts',
  ],
  out: './packages/db/migrations',
  dbCredentials: {
    url:
      process.env['DATABASE_URL'] ??
      'postgres://postgres:postgres@localhost:5432/peopletrak',
  },
});
