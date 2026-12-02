import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '../../../domain/entities/user.js';
import type { UserAuthenticationRepository } from '../../../domain/ports/user-authentication.repository.js';
import { UserAuthenticationRepositoryProvider } from '../../../domain/ports/user-authentication.repository.js';

@Injectable()
export class LogoutUserUseCase {
  constructor(
    @Inject(UserAuthenticationRepositoryProvider)
    private readonly authenticationRepository: UserAuthenticationRepository,
  ) {}

  async execute(userId: UserId, sessionId: string): Promise<void> {
    await this.authenticationRepository.clearSession(userId, sessionId);
  }
}
