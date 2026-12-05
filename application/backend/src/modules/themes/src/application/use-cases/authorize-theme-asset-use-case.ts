import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@pleey/domain/identity';
import { PartyParticipantStatus } from '@pleey/domain/party';
import { ThemeError, ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeAssetAccessReader } from '../ports/theme-asset-access-reader.js';

@Injectable()
export class AuthorizeThemeAssetUseCase {
  constructor(@Inject(ThemeAssetAccessReader) private readonly reader: ThemeAssetAccessReader) {}
  async execute(assetId: string, userId: UserId): Promise<void> {
    const facts = await this.reader.read(assetId, userId);
    if (
      !facts ||
      !(
        facts.organizationMember ||
        facts.hostingParty ||
        facts.participation.some(
          (status) => status === PartyParticipantStatus.ADMITTED || status === PartyParticipantStatus.FINISHED,
        )
      )
    )
      throw new ThemeError(ThemeErrorCode.NOT_FOUND, { assetId });
  }
}
