import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import { type OrganizationId } from '@pleey/domain/organization';
import type { ThemeId } from '@pleey/domain/theme';
import { ThemeError, ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeRepository } from '../../domain/ports/theme-repository.js';
import { ThemePermissionService } from '../services/theme-permission-service.js';

@Injectable()
export class GetThemeUseCase {
  constructor(
    @Inject(ThemeRepository) private readonly repository: ThemeRepository,
    @Inject(ThemePermissionService) private readonly permissions: ThemePermissionService,
  ) {}

  async execute(organizationId: OrganizationId, userId: UserId, themeId: ThemeId) {
    await this.permissions.assertCan(organizationId, userId, 'update');
    const theme = await this.repository.findById(organizationId, themeId);
    if (!theme) throw new ThemeError(ThemeErrorCode.NOT_FOUND, { organizationId, themeId });
    return theme;
  }
}
