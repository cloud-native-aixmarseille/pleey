import {
  applyMockFactoryConfig,
  type MockFactoryConfig,
  type MockFactoryMethodKinds,
  mockFn,
} from '@pleey/backend-primitives/testing';
import type { Mocked } from 'vitest';
import type { AuthTokenService } from '../../domain/ports/auth-token.service.js';

type AuthTokenServiceLike = Pick<
  AuthTokenService,
  'hashToken' | 'createTokenPair' | 'verifyRefreshToken' | 'mapTokensToResponse'
>;

const AUTH_TOKEN_SERVICE_METHOD_KINDS: MockFactoryMethodKinds<AuthTokenServiceLike> = {
  resolved: ['verifyRefreshToken'],
  returned: ['hashToken', 'createTokenPair', 'mapTokensToResponse'],
};

export const createAuthTokenServiceMock = (
  config: MockFactoryConfig<AuthTokenServiceLike> = {},
): Mocked<AuthTokenServiceLike> => {
  const mock: Mocked<AuthTokenServiceLike> = {
    hashToken: mockFn<AuthTokenServiceLike['hashToken']>(),
    createTokenPair: mockFn<AuthTokenServiceLike['createTokenPair']>(),
    verifyRefreshToken: mockFn<AuthTokenServiceLike['verifyRefreshToken']>(),
    mapTokensToResponse: mockFn<AuthTokenServiceLike['mapTokensToResponse']>(),
  };

  applyMockFactoryConfig(mock, config, AUTH_TOKEN_SERVICE_METHOD_KINDS);
  return mock;
};
