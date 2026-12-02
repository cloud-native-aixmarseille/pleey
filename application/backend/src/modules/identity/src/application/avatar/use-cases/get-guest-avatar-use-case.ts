import { Inject, Injectable } from '@nestjs/common';
import { type Media } from '@pleey/backend-media/contracts';
import type { GuestId } from '@pleey/domain/identity';
import { AvatarNotFoundError } from '../../../domain/errors/index.js';
import { type GuestRepository, GuestRepositoryProvider } from '../../../domain/ports/guest.repository.js';
import { UserAvatarService } from '../../../domain/services/user-avatar-service.js';
import { GuestIdentifier } from '../../shared/services/identifiers/guest-identifier.js';

@Injectable()
export class GetGuestAvatarUseCase {
  constructor(
    @Inject(GuestRepositoryProvider)
    private readonly guestRepository: GuestRepository,
    private readonly userAvatarService: UserAvatarService,
    private readonly guestIdentifier: GuestIdentifier,
  ) {}

  async execute(encodedGuestId: string): Promise<Media> {
    const guestId = this.resolveGuestId(encodedGuestId);

    const guest = await this.guestRepository.findById(guestId);

    if (!guest) {
      throw new AvatarNotFoundError({ guestId });
    }

    return this.userAvatarService.generateAvatar(guest.avatarSeed);
  }

  private resolveGuestId(encodedGuestId: string): GuestId {
    let decodedGuestId: string;

    try {
      decodedGuestId = decodeURIComponent(encodedGuestId);
    } catch {
      throw new AvatarNotFoundError({
        encodedGuestId,
        reason: 'invalidUrlEncoding',
      });
    }

    const guestId = this.guestIdentifier.parseOrNull(decodedGuestId);

    if (guestId === null) {
      throw new AvatarNotFoundError({
        decodedGuestId,
        encodedGuestId,
        reason: 'invalidGuestId',
      });
    }

    return guestId;
  }
}
