import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '../../../domain/entities/user.js';
import { UserNotFoundError } from '../../../domain/errors/index.js';
import type { UserRepository } from '../../../domain/ports/user.repository.js';
import { UserRepositoryProvider } from '../../../domain/ports/user.repository.js';
import type { UserProfileSnapshot } from '../../../domain/types/user-profile-snapshot.js';

@Injectable()
export class GetCurrentUserUseCase {
  constructor(
    @Inject(UserRepositoryProvider)
    private readonly userRepository: UserRepository,
  ) {}

  async execute(userId: UserId): Promise<UserProfileSnapshot> {
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new UserNotFoundError({ userId });
    }

    return user.toProfileSnapshot();
  }
}
