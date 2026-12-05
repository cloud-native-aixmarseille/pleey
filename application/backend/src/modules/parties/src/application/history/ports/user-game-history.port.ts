import type { UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import { PartyHistoryRole } from '@pleey/domain/party';

interface UserGameHistoryEntry {
  partyId: string;
  title: string;
  gameType: string;
  status: string;
  createdAt: Date;
  role: PartyHistoryRole.HOST | PartyHistoryRole.PLAYER;
  points: number | null;
}

export type UserGameHistoryPage = PaginatedResult<UserGameHistoryEntry>;

export const UserGameHistoryPortProvider = Symbol('UserGameHistoryPort');

export interface UserGameHistoryPort {
  list(userId: UserId, query: PaginationQuery): Promise<UserGameHistoryPage>;
}
