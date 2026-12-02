import { Inject, Injectable } from '@nestjs/common';
import type { PaginationQuery } from '@pleey/domain/pagination';
import type { UserId } from '../../../domain/entities/user.js';
import {
  type UserSessionManagementPort,
  UserSessionManagementPortProvider,
} from '../../../domain/ports/user-session-management.port.js';

@Injectable()
export class ListOtherSessionsUseCase {
  constructor(@Inject(UserSessionManagementPortProvider) private readonly sessions: UserSessionManagementPort) {}

  execute(userId: UserId, currentSessionId: string, query: PaginationQuery) {
    return this.sessions.listOthers(userId, currentSessionId, query);
  }
}
