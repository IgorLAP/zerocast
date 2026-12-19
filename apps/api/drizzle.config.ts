import { defineConfig } from 'drizzle-kit';

const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL não definida.');

export default defineConfig({
  dialect: 'postgresql',
  schema: '../../packages/db/src/schema.ts',
  out: './src/db/migrations',
  dbCredentials: { url },
});
