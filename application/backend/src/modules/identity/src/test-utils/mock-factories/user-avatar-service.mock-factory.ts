import {
  applyMockFactoryConfig,
  type MockFactoryConfig,
  type MockFactoryMethodKinds,
  mockFn,
} from '@pleey/backend-primitives/testing';
import type { Mocked } from 'vitest';
import type { UserAvatarService } from '../../domain/services/user-avatar-service.js';

type UserAvatarServiceLike = Pick<UserAvatarService, 'generateAvatar'>;

const USER_AVATAR_SERVICE_METHOD_KINDS: MockFactoryMethodKinds<UserAvatarServiceLike> = {
  resolved: [],
  returned: ['generateAvatar'],
};

export const createUserAvatarServiceMock = (
  config: MockFactoryConfig<UserAvatarServiceLike> = {},
): Mocked<UserAvatarServiceLike> => {
  const mock: Mocked<UserAvatarServiceLike> = {
    generateAvatar: mockFn<UserAvatarServiceLike['generateAvatar']>(),
  };

  applyMockFactoryConfig(mock, config, USER_AVATAR_SERVICE_METHOD_KINDS);
  return mock;
};
