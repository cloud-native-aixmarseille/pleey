import { dirname } from 'node:path';
import { AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConnectionString } from '@pleey/backend-database/configuration';
import { defineConfig } from 'prisma/config';

export = defineConfig({
  schema: require.resolve('@pleey/backend-database/prisma/schema.prisma'),
  datasource: {
    url: readDatabaseConnectionString(new AppEnvironment()),
  },
  migrations: {
    path: dirname(require.resolve('@pleey/backend-database/prisma/migrations/migration_lock.toml')),
  },
});
