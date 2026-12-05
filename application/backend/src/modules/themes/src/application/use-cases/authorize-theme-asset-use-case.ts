import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@pleey/domain/identity';
import { ThemeError, ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeAssetAccessReader } from '../ports/theme-asset-access-reader.js';

@Injectable()
export class AuthorizeThemeAssetUseCase {
  constructor(@Inject(ThemeAssetAccessReader) private readonly reader: ThemeAssetAccessReader) {}
  async execute(assetId: string, userId: UserId): Promise<void> {
    const facts = await this.reader.read(assetId, userId);
    if (!facts || !(facts.organizationMember || facts.partyAccess))
      throw new ThemeError(ThemeErrorCode.NOT_FOUND, { assetId });
  }
}
