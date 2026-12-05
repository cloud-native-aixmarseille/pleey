import type { NodePgDatabase, NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import type { PgliteQueryResultHKT } from 'drizzle-orm/pglite';
import type { Pool } from 'pg';
import type * as relations from './relations.js';
import type * as tables from './schema.js';

export type DatabaseSchema = typeof tables & typeof relations;

/** Infrastructure SQL contract; the in-memory driver is used only by test fixtures. */
export type Database = PgDatabase<NodePgQueryResultHKT | PgliteQueryResultHKT, DatabaseSchema>;
export type DatabaseTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type PostgresDatabase = NodePgDatabase<DatabaseSchema> & { readonly $client: Pool };

export interface DatabaseConfiguration {
  readonly connectionString: string;
  readonly maxConnections: number;
  readonly connectionTimeoutMs: number;
  readonly statementTimeoutMs: number;
}
