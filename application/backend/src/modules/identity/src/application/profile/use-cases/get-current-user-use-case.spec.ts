import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { IdentityErrorCode } from '../../../domain/enums/identity-error-code.enum.js';
import { createUserFixture } from '../../../test-utils/fixtures/unit/user.fixture.js';
import { createUserRepositoryMock } from '../../../test-utils/mock-factories/user-repository.mock-factory.js';
import { GetCurrentUserUseCase } from './get-current-user-use-case.js';

describe('GetCurrentUserUseCase', () => {
  it('throws USER_NOT_FOUND when user does not exist', async () => {
    // Arrange
    const userRepository = createUserRepositoryMock({ findById: null });

    const useCase = new GetCurrentUserUseCase(userRepository);

    // Act + Assert
    await expect(useCase.execute(backendTestIdentifiers.user(123))).rejects.toThrow(IdentityErrorCode.USER_NOT_FOUND);
  });

  it('returns a public profile for existing user', async () => {
    // Arrange
    const user = createUserFixture();

    const userRepository = createUserRepositoryMock({ findById: user });

    const useCase = new GetCurrentUserUseCase(userRepository);
    // Act
    const result = await useCase.execute(backendTestIdentifiers.user(1));

    // Assert
    expect(result).toMatchObject({
      id: backendTestIdentifiers.user(1),
      username: 'alice',
      email: 'alice@example.com',
    });
  });
});
