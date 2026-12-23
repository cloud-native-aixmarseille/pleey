import { Media } from '@pleey/backend-media/domain';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { describe, expect, it, vi } from 'vitest';
import { IdentityErrorCode } from '../../../domain/enums/identity-error-code.enum.js';
import { createUserAvatarServiceMock } from '../../../test-utils/mock-factories/user-avatar-service.mock-factory.js';
import { GuestIdentifier } from '../../shared/services/identifiers/guest-identifier.js';
import { GetGuestAvatarUseCase } from './get-guest-avatar-use-case.js';

const guestIdentifier = new GuestIdentifier();

describe('GetGuestAvatarUseCase', () => {
  it('throws AVATAR_NOT_FOUND when guest id is invalid', async () => {
    // Arrange
    const guestRepository = {
      findById: vi.fn(),
    };
    const userAvatarService = createUserAvatarServiceMock();

    const useCase = new GetGuestAvatarUseCase(guestRepository as never, userAvatarService as never, guestIdentifier);

    // Act + Assert
    await expect(useCase.execute('%')).rejects.toThrow(IdentityErrorCode.AVATAR_NOT_FOUND);
  });

  it('throws AVATAR_NOT_FOUND when guest does not exist', async () => {
    // Arrange
    const guestId = backendTestIdentifiers.guest('guest-1');
    const guestRepository = {
      findById: vi.fn().mockResolvedValue(null),
    };
    const userAvatarService = createUserAvatarServiceMock();

    const useCase = new GetGuestAvatarUseCase(guestRepository as never, userAvatarService as never, guestIdentifier);

    // Act + Assert
    await expect(useCase.execute(guestId)).rejects.toThrow(IdentityErrorCode.AVATAR_NOT_FOUND);
    expect(guestRepository.findById).toHaveBeenCalledWith(guestId);
  });

  it('returns raw svg buffer for the guest avatar seed resolved from guest id', async () => {
    // Arrange
    const guestId = backendTestIdentifiers.guest('guest-1');
    const svgBuffer = Buffer.from('<svg />', 'utf8');
    const avatar = new Media(null, 'image/svg+xml', svgBuffer);
    const guestRepository = {
      findById: vi.fn().mockResolvedValue({ avatarSeed: 'guest-seed-1' }),
    };
    const userAvatarService = createUserAvatarServiceMock();
    userAvatarService.generateAvatar.mockReturnValue(avatar);

    const useCase = new GetGuestAvatarUseCase(guestRepository as never, userAvatarService as never, guestIdentifier);
    // Act
    const result = await useCase.execute(encodeURIComponent(guestId));

    // Assert
    expect(guestRepository.findById).toHaveBeenCalledWith(guestId);
    expect(userAvatarService.generateAvatar).toHaveBeenCalledWith('guest-seed-1');
    expect(result).toBe(avatar);
  });
});
