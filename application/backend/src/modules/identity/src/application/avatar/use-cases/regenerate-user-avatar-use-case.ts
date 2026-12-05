import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '../../../domain/entities/user.js';
import { UserNotFoundError } from '../../../domain/errors/index.js';
import type { UserRepository } from '../../../domain/ports/user.repository.js';
import { UserRepositoryProvider } from '../../../domain/ports/user.repository.js';
import { UserAvatarService } from '../../../domain/services/user-avatar-service.js';
import type { IdentityAuthority } from '../../../domain/types/identity-transfer.js';
import type { UserProfileSnapshot } from '../../../domain/types/user-profile-snapshot.js';

@Injectable()
export class RegenerateUserAvatarUseCase {
  constructor(
    @Inject(UserRepositoryProvider)
    private readonly userRepository: UserRepository,
    private readonly userAvatarService: UserAvatarService,
  ) {}

  async execute(authority: IdentityAuthority): Promise<UserProfileSnapshot> {
    const userId = authority.userId as UserId;
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new UserNotFoundError({ userId });
    }

    const avatar = this.userAvatarService.generateAvatar();
    const updated = await this.userRepository.updateAvatar(authority, avatar);

    return updated.toProfileSnapshot();
  }
}
