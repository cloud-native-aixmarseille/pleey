import { Media } from '@pleey/backend-media/domain';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { describe, expect, it } from 'vitest';
import { IdentityErrorCode } from '../../../domain/enums/identity-error-code.enum.js';
import { createUserFixture } from '../../../test-utils/fixtures/unit/user.fixture.js';
import { createUserAvatarServiceMock } from '../../../test-utils/mock-factories/user-avatar-service.mock-factory.js';
import { createUserRepositoryMock } from '../../../test-utils/mock-factories/user-repository.mock-factory.js';
import { RegenerateUserAvatarUseCase } from './regenerate-user-avatar-use-case.js';

describe('RegenerateUserAvatarUseCase', () => {
  it('throws USER_NOT_FOUND when user does not exist', async () => {
    // Arrange
    const userRepository = createUserRepositoryMock({ findById: null });
    const userAvatarService = createUserAvatarServiceMock();

    const useCase = new RegenerateUserAvatarUseCase(userRepository, userAvatarService as never);

    // Act + Assert
    await expect(
      useCase.execute({ userId: backendTestIdentifiers.user(1), sessionId: 'native-session' }),
    ).rejects.toThrow(IdentityErrorCode.USER_NOT_FOUND);
  });

  it('updates avatar svg and returns public profile', async () => {
    // Arrange
    const createdAt = new Date();
    const user = createUserFixture({
      id: backendTestIdentifiers.user(1),
      username: 'alice',
      email: 'alice@example.com',
      avatar: new Media(null, 'image/svg+xml', Buffer.from('<svg>AAA</svg>', 'utf8')),
      createdAt,
    });

    const updated = createUserFixture({
      id: backendTestIdentifiers.user(1),
      username: 'alice',
      email: 'alice@example.com',
      avatar: new Media(null, 'image/svg+xml', Buffer.from('<svg>BBB</svg>', 'utf8')),
      createdAt,
    });

    const userRepository = createUserRepositoryMock({
      findById: user,
      updateAvatar: updated,
    });

    const avatar = new Media(null, 'image/svg+xml', Buffer.from('<svg />', 'utf8'));
    const userAvatarService = createUserAvatarServiceMock({
      generateAvatar: avatar,
    });

    const useCase = new RegenerateUserAvatarUseCase(userRepository, userAvatarService as never);
    // Act
    const result = await useCase.execute({ userId: backendTestIdentifiers.user(1), sessionId: 'native-session' });

    // Assert
    expect(userAvatarService.generateAvatar).toHaveBeenCalledTimes(1);
    expect(userRepository.updateAvatar).toHaveBeenCalledWith(
      { userId: backendTestIdentifiers.user(1), sessionId: 'native-session' },
      avatar,
    );
    expect(result).toMatchObject({ id: backendTestIdentifiers.user(1), username: 'alice' });
  });
});
