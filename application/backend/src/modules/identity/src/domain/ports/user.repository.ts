import type { Media } from '@pleey/backend-media/contracts';
import type { User, UserId } from '../entities/user.js';
import type { IdentityAuthority } from '../types/identity-transfer.js';

export const UserRepositoryProvider = Symbol('UserRepository');

/** Registered profile reads and application-owned avatar persistence. Native auth owns credentials and profile changes. */
export interface UserRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: UserId): Promise<User | null>;
  findByUsername(username: string): Promise<User | null>;
  updateAvatar(authority: IdentityAuthority, avatar: Media): Promise<User>;
}
