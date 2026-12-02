import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '../../../domain/entities/user.js';
import { UserAlreadyExistsError, UserNotFoundError } from '../../../domain/errors/index.js';
import type { UserRepository } from '../../../domain/ports/user.repository.js';
import { UserRepositoryProvider } from '../../../domain/ports/user.repository.js';
import type { UserProfileSnapshot } from '../../../domain/types/user-profile-snapshot.js';
import type { UpdateProfileDto } from '../dto/update-profile-dto.js';

@Injectable()
export class UpdateUserProfileUseCase {
  constructor(
    @Inject(UserRepositoryProvider)
    private readonly userRepository: UserRepository,
  ) {}

  async execute(userId: UserId, dto: UpdateProfileDto): Promise<UserProfileSnapshot> {
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new UserNotFoundError({ userId });
    }

    if (dto.email) {
      const existingByEmail = await this.userRepository.findByEmail(dto.email);
      if (existingByEmail && existingByEmail.id !== userId) {
        throw new UserAlreadyExistsError({
          conflictingUserId: existingByEmail.id,
          email: dto.email,
          userId,
        });
      }
    }

    if (dto.username) {
      const existingByUsername = await this.userRepository.findByUsername(dto.username);
      if (existingByUsername && existingByUsername.id !== userId) {
        throw new UserAlreadyExistsError({
          conflictingUserId: existingByUsername.id,
          userId,
          username: dto.username,
        });
      }
    }

    const updated = await this.userRepository.updateProfile(userId, {
      username: dto.username,
      email: dto.email,
    });

    return updated.toProfileSnapshot();
  }
}
