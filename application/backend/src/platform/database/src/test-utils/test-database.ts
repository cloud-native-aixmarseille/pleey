import type { PGlite } from '@electric-sql/pglite';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import type { DatabaseSchema, PostgresDatabase } from '../database.js';

export type EmbeddedDatabase = PgliteDatabase<DatabaseSchema> & { readonly $client: PGlite };
export type TestDatabase = PostgresDatabase | EmbeddedDatabase;
