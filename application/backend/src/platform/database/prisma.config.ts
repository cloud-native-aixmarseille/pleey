import { AppEnvironment } from '@pleey/backend-configuration';
import { defineConfig } from 'prisma/config';

const environment = new AppEnvironment();

export default defineConfig({
  schema: './prisma/schema.prisma',
  datasource: {
    // Client generation does not connect to a database.
    url: environment.getOptionalString('DATABASE_URL') ?? '',
    shadowDatabaseUrl: environment.getOptionalString('SHADOW_DATABASE_URL'),
  },
});
