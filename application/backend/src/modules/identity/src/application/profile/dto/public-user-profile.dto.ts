import type { UserProfileSnapshot } from '../../../domain/types/user-profile-snapshot.js';

export type PublicUserProfile = Omit<UserProfileSnapshot, 'avatarVersion'> & {
  avatarUri: string | null;
};
