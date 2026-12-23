import { type UserId } from '@pleey/domain/identity';
import type { PaginationQuery } from '@pleey/domain/pagination';

export interface ListPartiesDto extends PaginationQuery {
  readonly userId: UserId;
}
