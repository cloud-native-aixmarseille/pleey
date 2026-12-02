import { type Media } from '@pleey/backend-media/contracts';
import type { UserId } from '@pleey/domain/identity';
import type { UserProfileSnapshot } from '../types/user-profile-snapshot.js';

export type { UserId } from '@pleey/domain/identity';

/**
 * User Domain Entity
 * Represents a user in the application
 */
export class User {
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
