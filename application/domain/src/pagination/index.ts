export const PAGINATION_LIMITS = {
  defaultPage: 1,
  defaultPageSize: 9,
  maxPage: 10000,
  maxPageSize: 100,
} as const;

export interface PaginatedResult<TItem> {
  readonly items: readonly TItem[];
  readonly totalCount: number;
  readonly overallCount: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
}

export interface PaginationQuery {
  readonly page?: number;
  readonly pageSize?: number;
  readonly search?: string;
}
