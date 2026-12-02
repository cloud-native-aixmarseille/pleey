import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import { type OrganizationId } from '@pleey/domain/organization';
import type { ThemeId } from '@pleey/domain/theme';
import { ThemeError, ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeRepository } from '../../domain/ports/theme-repository.js';
import { ThemeDocumentValidator } from '../services/theme-document-validator.js';
import { ThemePermissionService } from '../services/theme-permission-service.js';

@Injectable()
export class SaveThemeUseCase {
  constructor(
    @Inject(ThemeRepository) private readonly repository: ThemeRepository,
    @Inject(ThemePermissionService) private readonly permissions: ThemePermissionService,
    @Inject(ThemeDocumentValidator) private readonly validator: ThemeDocumentValidator,
  ) {}
  async execute(
    organizationId: OrganizationId,
    userId: UserId,
    value: unknown,
    themeId?: ThemeId,
    expectedRevision?: number,
  ) {
    await this.permissions.assertCan(organizationId, userId, themeId ? 'update' : 'create');
    if (
      themeId &&
      (!themeId.startsWith('custom:') || !Number.isInteger(expectedRevision) || (expectedRevision ?? 0) < 1)
    )
      throw new ThemeError(ThemeErrorCode.REVISION_CONFLICT, { themeId });
    if (themeId && !(await this.repository.findById(organizationId, themeId)))
      throw new ThemeError(ThemeErrorCode.NOT_FOUND, { organizationId, themeId });
    const document = this.validator.parse(value);
    for (const assetId of Object.values(document.overrides.assets ?? {})) {
      if (assetId && !(await this.repository.assetBelongsToOrganization(organizationId, assetId)))
        throw new ThemeError(ThemeErrorCode.INVALID_ASSET, { organizationId, assetId });
    }
    return this.repository.save(organizationId, document, themeId, expectedRevision);
  }
}
