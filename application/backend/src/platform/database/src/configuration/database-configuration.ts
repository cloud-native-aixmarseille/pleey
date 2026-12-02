import { AppEnvironment } from '@pleey/backend-configuration';

export function readDatabaseConnectionString(environment: AppEnvironment): string {
  return environment.getRequiredString('DATABASE_URL');
}
