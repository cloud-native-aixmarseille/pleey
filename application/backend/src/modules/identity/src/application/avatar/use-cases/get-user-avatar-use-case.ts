import { Inject, Injectable } from '@nestjs/common';
import { type Media } from '@pleey/backend-media/contracts';
import type { UserId } from '../../../domain/entities/user.js';
import { AvatarNotFoundError, UserNotFoundError } from '../../../domain/errors/index.js';
import type { UserRepository } from '../../../domain/ports/user.repository.js';
import { UserRepositoryProvider } from '../../../domain/ports/user.repository.js';

@Injectable()
export class GetUserAvatarUseCase {
  constructor(
    @Inject(UserRepositoryProvider)
    private readonly userRepository: UserRepository,
  ) {}

  async execute(userId: UserId): Promise<Media> {
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new UserNotFoundError({ userId });
    }

    if (!user.avatar) {
      throw new AvatarNotFoundError({ userId });
    }

    return user.avatar;
  }
}
