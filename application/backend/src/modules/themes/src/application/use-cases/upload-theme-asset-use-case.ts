import { Inject, Injectable } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { Capability } from '@pleey/domain/capabilities';
import { type UserId } from '@pleey/domain/identity';
import { type OrganizationId } from '@pleey/domain/organization';
import { ThemeRepository } from '../../domain/ports/theme-repository.js';
import { type ThemeAssetUploadSource, ThemeImageProcessorPort } from '../ports/theme-image-processor.port.js';
import { ThemePermissionService } from '../services/theme-permission-service.js';
@Injectable()
export class UploadThemeAssetUseCase {
  constructor(
    @Inject(ThemeRepository) private readonly repository: ThemeRepository,
    @Inject(ThemePermissionService) private readonly permissions: ThemePermissionService,
    @Inject(ThemeImageProcessorPort) private readonly processor: ThemeImageProcessorPort,
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
  ) {}
  async execute(organizationId: OrganizationId, userId: UserId, source: ThemeAssetUploadSource) {
    this.capabilities.require(Capability.MEDIA);
    await this.permissions.assertCan(organizationId, userId, 'uploadAsset');
    const input = await source.read();
    const image = await this.processor.process(input.content, input.mimeType);
    return this.repository.createAsset(organizationId, image);
  }
}
