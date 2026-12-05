import { Inject, Injectable } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { Capability } from '@pleey/domain/capabilities';
import type { ThemeAssetId } from '../../domain/entities/managed-theme.js';
import { ThemeError, ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeRepository } from '../../domain/ports/theme-repository.js';

@Injectable()
export class GetThemeAssetUseCase {
  constructor(
    @Inject(ThemeRepository) private readonly repository: ThemeRepository,
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
  ) {}

  async execute(id: ThemeAssetId) {
    this.capabilities.require(Capability.MEDIA);
    const asset = await this.repository.findAsset(id);
    if (!asset) throw new ThemeError(ThemeErrorCode.NOT_FOUND, { assetId: id });
    return asset;
  }
}
