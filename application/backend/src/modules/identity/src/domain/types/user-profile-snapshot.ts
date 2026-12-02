import type { UserId } from '@pleey/domain/identity';

export interface UserProfileSnapshot {
  id: UserId;
  username: string;
  email: string;
  createdAt: Date;
  avatarVersion: string | null;
}
