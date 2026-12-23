import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppEnvironment } from '@pleey/backend-configuration';
import { createAppEnvironmentFixture } from '@pleey/backend-configuration/testing';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';
import { describe, expect, it } from 'vitest';
import { AppConfiguration } from './app-configuration.js';

const minimal: CapabilityValues = {
  [Capability.EMAIL]: false,
  [Capability.MEDIA]: false,
  [Capability.IMPORTS]: false,
  [Capability.CAPTCHA]: false,
  [Capability.DISTRIBUTED_PARTIES]: false,
};
const enabled = { ...minimal, email: true, media: true, imports: true, captcha: true };
const read = (overrides: NodeJS.ProcessEnv = {}, capabilities = enabled) =>
  new AppConfiguration(
    new AppEnvironment(createAppEnvironmentFixture(overrides)),
    capabilities,
  ).getRuntimeConfiguration();

describe('AppConfiguration', () => {
  it('starts without optional credentials and ignores inactive provider settings', () => {
    // Arrange
    const environment = new AppEnvironment({
      APP_VERSION: '1.2.3',
      FRONTEND_URL: 'https://play.example',
      BETTER_AUTH_SECRET: 'test-authentication-secret-at-least-32-bytes',
      FILE_STORAGE_PROVIDER: 'invalid',
      VALKEY_URL: 'invalid',
    });
    // Act
    const configuration = new AppConfiguration(environment, minimal).getRuntimeConfiguration();
    // Assert
    expect(configuration.fileStorage).toBeNull();
    expect(configuration.mediaAccessTtlSeconds).toBeNull();
    expect(configuration.identity.captcha).toBeNull();
    expect(configuration.identity.email).toBe(false);
    expect(configuration.server).toMatchObject({
      trustedProxyCidrs: [],
      graphiqlEnabled: false,
      graphqlIntrospectionEnabled: false,
      port: 3000,
    });
  });

  it('validates enabled providers and preserves explicit settings independently of NODE_ENV', () => {
    // Arrange + Act
    const configuration = read({
      NODE_ENV: 'production',
      APP_VERSION: ' 1.2.3 ',
      FRONTEND_URL: 'https://play.example',
      TRUSTED_PROXY_CIDRS: '10.42.0.0/16,::1',
      PORT: '65535',
      GRAPHQL_GRAPHIQL_ENABLED: 'true',
      FILE_STORAGE_S3_ENDPOINT: 'https://s3.example/',
      FILE_STORAGE_S3_PUBLIC_ENDPOINT: 'https://cdn.example/assets/',
      FILE_STORAGE_S3_VIRTUAL_HOST_STYLE: 'true',
      MEDIA_ACCESS_TTL_SECONDS: '600',
      FILE_STORAGE_REQUIRE_HTTPS: 'true',
    });
    // Assert
    expect(configuration.applicationVersion).toBe('1.2.3');
    expect(configuration.server).toMatchObject({
      port: 65535,
      graphiqlEnabled: true,
      trustedProxyCidrs: ['10.42.0.0/16', '::1'],
    });
    expect(configuration.identity.authentication).toMatchObject({
      publicOrigin: 'https://play.example',
      trustedOrigins: ['https://play.example'],
    });
    expect(configuration.mediaAccessTtlSeconds).toBe(600);
    expect(configuration.fileStorage).toMatchObject({
      endpoint: 'https://s3.example',
      publicEndpoint: 'https://cdn.example/assets',
      virtualHostStyle: true,
    });
  });

  it.each([
    ['BETTER_AUTH_SECRET', undefined],
    ['BETTER_AUTH_SECRET', 'short'],
    ['CAP_SECRET', 'short'],
    ['VALKEY_URL', 'https://cache.example'],
    ['VALKEY_URL', 'redis:///'],
    ['FRONTEND_URL', 'https://user:password@play.example'],
    ['FRONTEND_URL', 'https://play.example/path'],
    ['FRONTEND_URL', 'javascript:alert(1)'],
    ['FRONTEND_REQUIRE_HTTPS', 'sometimes'],
    ['GRAPHQL_GRAPHIQL_ENABLED', ''],
    ['GRAPHQL_INTROSPECTION_ENABLED', 'TRUE'],
    ['I18N_WATCH_ENABLED', '1'],
    ['PORT', '65536'],
    ['PORT', '0'],
    ['PORT', '1e3'],
    ['PASSWORD_RESET_TOKEN_LIFETIME_MINUTES', '-1'],
    ['TRUSTED_PROXY_CIDRS', 'invalid'],
    ['FILE_STORAGE_S3_ENDPOINT', 'file:///media'],
    ['FILE_STORAGE_S3_PUBLIC_ENDPOINT', 'https://user:secret@media.example'],
    ['FILE_STORAGE_S3_PUBLIC_ENDPOINT', 'https://media.example/?secret=token'],
    ['FILE_STORAGE_S3_BUCKET', '../media'],
    ['FILE_STORAGE_S3_BUCKET', 'Uppercase'],
    ['MEDIA_ACCESS_TTL_SECONDS', '59'],
    ['MEDIA_ACCESS_TTL_SECONDS', '901'],
    ['PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES', '0'],
    ['FEEDBACK_URL', 'https://user:password@feedback.example'],
  ])('rejects invalid active configuration %s=%s', (name, value) => {
    // Act + Assert
    expect(() => read({ [name]: value })).toThrow(name);
  });

  it('enforces explicit HTTPS requirements', () => {
    // Arrange + Act + Assert
    expect(() => read({ FRONTEND_REQUIRE_HTTPS: 'true' })).toThrow('HTTPS');
    expect(() =>
      read({ FILE_STORAGE_REQUIRE_HTTPS: 'true', FILE_STORAGE_S3_PUBLIC_ENDPOINT: 'http://delivery.example.test' }),
    ).toThrow('FILE_STORAGE_S3_PUBLIC_ENDPOINT');
  });

  it('reads mounted secrets without exposing file paths as values', () => {
    // Arrange
    const directory = mkdtempSync(join(tmpdir(), 'pleey-config-'));
    const secret = 'mounted-authentication-secret-at-least-32-bytes';
    writeFileSync(join(directory, 'auth'), `${secret}\n`);
    // Act + Assert
    try {
      const configuration = read({ BETTER_AUTH_SECRET: undefined, BETTER_AUTH_SECRET_FILE: join(directory, 'auth') });
      expect(configuration.identity.authentication.secret).toBe(secret);
    } finally {
      rmSync(directory, { recursive: true });
    }
  });
});
