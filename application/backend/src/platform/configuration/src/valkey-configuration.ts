import { AppConfigurationError } from './app-configuration-error.js';
import { AppEnvironment } from './app-environment.js';

export class ValkeyConfiguration {
  constructor(private readonly environment: AppEnvironment) {}
  readUrl(): string {
    const value = this.environment.getRequiredString('VALKEY_URL');
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new AppConfigurationError('VALKEY_URL must be a Redis URL');
    }
    if (
      !['redis:', 'rediss:'].includes(parsed.protocol) ||
      !parsed.hostname ||
      parsed.hash ||
      parsed.search ||
      !/^\/(?:[0-9]+)?$/.test(parsed.pathname || '/')
    )
      throw new AppConfigurationError('VALKEY_URL must use redis:// or rediss:// with a hostname and database number');
    return value;
  }
}
