import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// Local development: use the API's database (apps/api/.env), like the API and
// the seed do. A DATABASE_URL set in the shell still wins.
for (const file of ['apps/api/.env', '.env']) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
    break;
  }
}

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
