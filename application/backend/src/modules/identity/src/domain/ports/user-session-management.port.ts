import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { UserId } from '../entities/user.js';
import type { UserSessionDetails } from '../types/user-session.js';

export const UserSessionManagementPortProvider = Symbol('UserSessionManagementPort');

export interface UserSessionManagementPort {
  current(userId: UserId, sessionId: string): Promise<UserSessionDetails | null>;
  listOthers(
    userId: UserId,
    currentSessionId: string,
    query: PaginationQuery,
  ): Promise<PaginatedResult<UserSessionDetails>>;
  revokeOthers(userId: UserId, currentSessionId: string): Promise<void>;
}
