import { Injectable } from '@nestjs/common';
import type { PublicUserProfile } from '@pleey/backend-identity/application';
import type { UserProfileSnapshot } from '@pleey/backend-identity/domain';

@Injectable()
export class AuthProfilePresenter {
  presentUserProfile(profile: UserProfileSnapshot): PublicUserProfile {
    const { avatarVersion, ...publicProfile } = profile;
    return {
      ...publicProfile,
      avatarUri: avatarVersion ? `/api/avatars/users/${profile.id}?v=${encodeURIComponent(avatarVersion)}` : null,
    };
  }
}
