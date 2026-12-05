import { type Media } from '@pleey/backend-media/contracts';
import { createDomainError } from '@pleey/backend-primitives/errors';
import type { UserId } from '@pleey/domain/identity';
import { IDENTITY_ERROR_DEFINITIONS, IdentityErrorCode } from '../enums/identity-error-code.enum.js';
import type { UserProfileSnapshot } from '../types/user-profile-snapshot.js';

export type { UserId } from '@pleey/domain/identity';

/**
 * User Domain Entity
 * Represents a user in the application
 */
export class User {
  static avatarOwner<
    T extends { readonly isAnonymous: boolean; readonly deletedAt: Date | null; readonly banned: boolean },
  >(account: T | undefined): T {
    if (!account || account.isAnonymous || account.deletedAt || account.banned)
      throw createDomainError(IDENTITY_ERROR_DEFINITIONS[IdentityErrorCode.UNAUTHORIZED], {
        operation: 'updateAvatar',
      });
    return account;
  }

  constructor(
    public readonly id: UserId,
    public readonly username: string,
    public readonly email: string,
    public readonly avatar: Media | null,
    public readonly createdAt: Date,
  ) {}

  /**
   * Returns the user's profile data.
   */
  toSafeObject() {
    return { ...this };
  }

  toProfileSnapshot(): UserProfileSnapshot {
    return {
      id: this.id,
      username: this.username,
      email: this.email,
      createdAt: this.createdAt,
      avatarVersion: this.avatar?.versionToken() ?? null,
    };
  }
}
