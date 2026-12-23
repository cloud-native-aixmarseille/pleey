import { Injectable } from '@nestjs/common';
import { type Media } from '@pleey/backend-media/contracts';
import { AvatarNotFoundError } from '../../../domain/errors/index.js';
import { UserAvatarService } from '../../../domain/services/user-avatar-service.js';

@Injectable()
export class GetGuestAvatarPreviewUseCase {
  constructor(private readonly userAvatarService: UserAvatarService) {}

  execute(encodedAvatarSeed: string): Media {
    const avatarSeed = this.resolveAvatarSeed(encodedAvatarSeed);

    return this.userAvatarService.generateAvatar(avatarSeed);
  }

  private resolveAvatarSeed(encodedAvatarSeed: string): string {
    let decodedAvatarSeed: string;

    try {
      decodedAvatarSeed = decodeURIComponent(encodedAvatarSeed);
    } catch {
      throw new AvatarNotFoundError({
        encodedAvatarSeed,
        reason: 'invalidUrlEncoding',
      });
    }

    const avatarSeed = decodedAvatarSeed.trim();

    if (avatarSeed.length === 0) {
      throw new AvatarNotFoundError({
        encodedAvatarSeed,
        reason: 'emptyAvatarSeed',
      });
    }

    return avatarSeed;
  }
}
