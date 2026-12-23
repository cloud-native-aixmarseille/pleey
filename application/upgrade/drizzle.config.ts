import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['../backend/src/platform/database/src/schema.ts', './src/infrastructure/database/upgrade-schema.ts'],
  out: './drizzle',
});
