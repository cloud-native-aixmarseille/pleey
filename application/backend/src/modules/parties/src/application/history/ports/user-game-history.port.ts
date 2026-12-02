import type { UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';

interface UserGameHistoryEntry {
  partyId: string;
  title: string;
  gameType: string;
  status: string;
  createdAt: Date;
  role: 'host' | 'player';
  points: number | null;
}

export type UserGameHistoryPage = PaginatedResult<UserGameHistoryEntry>;

export const UserGameHistoryPortProvider = Symbol('UserGameHistoryPort');

export interface UserGameHistoryPort {
  list(userId: UserId, query: PaginationQuery): Promise<UserGameHistoryPage>;
}
