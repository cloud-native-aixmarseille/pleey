import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '../../../domain/entities/user.js';
import { UnauthorizedError } from '../../../domain/errors/index.js';
import {
  type UserSessionManagementPort,
  UserSessionManagementPortProvider,
} from '../../../domain/ports/user-session-management.port.js';

@Injectable()
export class GetCurrentSessionUseCase {
  constructor(@Inject(UserSessionManagementPortProvider) private readonly sessions: UserSessionManagementPort) {}

  async execute(userId: UserId, sessionId: string) {
    const session = await this.sessions.current(userId, sessionId);
    if (!session) throw new UnauthorizedError({ userId, reason: 'inactiveCurrentSession' });
    return session;
  }
}
