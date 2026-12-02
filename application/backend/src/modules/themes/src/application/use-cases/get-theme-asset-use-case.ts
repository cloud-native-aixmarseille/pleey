import { Inject, Injectable } from '@nestjs/common';
import type { ThemeAssetId } from '../../domain/entities/managed-theme.js';
import { ThemeError, ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeRepository } from '../../domain/ports/theme-repository.js';

@Injectable()
export class GetThemeAssetUseCase {
  constructor(@Inject(ThemeRepository) private readonly repository: ThemeRepository) {}

  async execute(id: ThemeAssetId) {
    const asset = await this.repository.findAsset(id);
    if (!asset) throw new ThemeError(ThemeErrorCode.NOT_FOUND, { assetId: id });
    return asset;
  }
}
