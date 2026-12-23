import { type OrganizationId } from '@pleey/domain/organization';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { ThemeDocument, ThemeId } from '@pleey/domain/theme';
import type { ManagedTheme } from '../entities/managed-theme.js';
export abstract class ThemeRepository {
  abstract findPage(organizationId: OrganizationId, query: PaginationQuery): Promise<PaginatedResult<ManagedTheme>>;
  abstract findById(organizationId: OrganizationId, id: ThemeId): Promise<ManagedTheme | null>;
  abstract save(
    organizationId: OrganizationId,
    document: ThemeDocument,
    id?: ThemeId,
    expectedRevision?: number,
  ): Promise<ManagedTheme>;
  abstract assetBelongsToOrganization(organizationId: OrganizationId, id: string): Promise<boolean>;
}
