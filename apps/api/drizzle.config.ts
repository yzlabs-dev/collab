import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
  migrations: {
    // Timestamp prefixes keep parallel task branches from colliding.
    prefix: 'timestamp',
  },
});
