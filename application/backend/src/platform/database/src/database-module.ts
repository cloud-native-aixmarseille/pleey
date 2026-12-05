import type { DynamicModule } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { createDatabase } from './create-database.js';
import type { DatabaseConfiguration, PostgresDatabase } from './database.js';

/** Register once in the root context. Native Nest Drizzle owns the ready client's shutdown. */
export function registerDatabase(
  configuration: DatabaseConfiguration,
  prepare?: (database: PostgresDatabase) => Promise<void>,
): DynamicModule {
  return DrizzleModule.forRootAsync({
    useFactory: async () => {
      const database = createDatabase(configuration);
      try {
        await prepare?.(database);
      } catch (error) {
        await database.$client.end();
        throw error;
      }
      return { db: database };
    },
  });
}
