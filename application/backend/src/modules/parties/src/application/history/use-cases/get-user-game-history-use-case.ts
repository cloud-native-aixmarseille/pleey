import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@pleey/domain/identity';
import type { PaginationQuery } from '@pleey/domain/pagination';
import { type UserGameHistoryPort, UserGameHistoryPortProvider } from '../ports/user-game-history.port.js';

@Injectable()
export class GetUserGameHistoryUseCase {
  constructor(@Inject(UserGameHistoryPortProvider) private readonly history: UserGameHistoryPort) {}

  execute(userId: UserId, query: PaginationQuery) {
    return this.history.list(userId, query);
  }
}
