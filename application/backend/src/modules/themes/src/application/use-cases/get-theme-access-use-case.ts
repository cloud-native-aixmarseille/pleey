import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import { type OrganizationId } from '@pleey/domain/organization';
import { ThemePermissionService } from '../services/theme-permission-service.js';

@Injectable()
export class GetThemeAccessUseCase {
  constructor(@Inject(ThemePermissionService) private readonly permissions: ThemePermissionService) {}

  execute(organizationId: OrganizationId, userId: UserId) {
    return this.permissions.resolve(organizationId, userId);
  }
}
