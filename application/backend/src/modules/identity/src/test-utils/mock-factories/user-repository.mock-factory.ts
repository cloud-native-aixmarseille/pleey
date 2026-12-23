import {
  applyMockFactoryConfig,
  type MockFactoryConfig,
  type MockFactoryMethodKinds,
  mockFn,
} from '@pleey/backend-primitives/testing';
import type { Mocked } from 'vitest';
import type { UserRepository } from '../../domain/ports/user.repository.js';

const USER_REPOSITORY_METHOD_KINDS: MockFactoryMethodKinds<UserRepository> = {
  resolved: ['findByEmail', 'findById', 'findByUsername', 'updateAvatar'],
  returned: [],
};

export const createUserRepositoryMock = (config: MockFactoryConfig<UserRepository> = {}): Mocked<UserRepository> => {
  const mock: Mocked<UserRepository> = {
    findByEmail: mockFn<UserRepository['findByEmail']>(),
    findById: mockFn<UserRepository['findById']>(),
    findByUsername: mockFn<UserRepository['findByUsername']>(),
    updateAvatar: mockFn<UserRepository['updateAvatar']>(),
  };

  applyMockFactoryConfig(mock, config, USER_REPOSITORY_METHOD_KINDS);
  return mock;
};
