import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import { type OrganizationId } from '@pleey/domain/organization';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { ThemePermissions } from '@pleey/domain/theme';
import type { ManagedTheme } from '../../domain/entities/managed-theme.js';
import { ThemeRepository } from '../../domain/ports/theme-repository.js';
import { ThemePermissionService } from '../services/theme-permission-service.js';

@Injectable()
export class ListThemesUseCase {
  constructor(
    @Inject(ThemeRepository) private readonly repository: ThemeRepository,
    @Inject(ThemePermissionService) private readonly permissions: ThemePermissionService,
  ) {}

  async execute(
    organizationId: OrganizationId,
    userId: UserId,
    query: PaginationQuery,
  ): Promise<PaginatedResult<ManagedTheme> & { readonly permissions: ThemePermissions }> {
    const permissions = await this.permissions.assertCan(organizationId, userId, 'read');
    return { ...(await this.repository.findPage(organizationId, query)), permissions };
  }
}
