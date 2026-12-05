import type { UserProfileSnapshot } from '@pleey/backend-identity/domain';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { describe, expect, it } from 'vitest';
import { AuthProfilePresenter } from './auth-profile-presenter.js';

describe('AuthProfilePresenter', () => {
  it.each([null, '42-1743465600000'])(
    'keeps avatar links on the installation origin and preserves version %s',
    (avatarVersion) => {
      // Arrange
      const profile: UserProfileSnapshot = {
        id: backendTestIdentifiers.user(7),
        username: 'captain',
        email: 'captain@example.test',
        avatarVersion,
        createdAt: new Date('2025-01-01T00:00:00.000Z'),
      };
      // Act
      const result = new AuthProfilePresenter().presentUserProfile(profile);
      // Assert
      expect(result.avatarUri).toBe(avatarVersion ? `/api/avatars/users/${profile.id}?v=${avatarVersion}` : null);
    },
  );
});
