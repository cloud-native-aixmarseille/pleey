import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '../../../domain/entities/user.js';
import {
  type UserSessionManagementPort,
  UserSessionManagementPortProvider,
} from '../../../domain/ports/user-session-management.port.js';

@Injectable()
export class RevokeOtherSessionsUseCase {
  constructor(@Inject(UserSessionManagementPortProvider) private readonly sessions: UserSessionManagementPort) {}

  execute(userId: UserId, currentSessionId: string) {
    return this.sessions.revokeOthers(userId, currentSessionId);
  }
}
