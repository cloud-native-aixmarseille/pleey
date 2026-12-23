import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@pleey/domain/identity';
import { PartyNotFoundError } from '../../../domain/errors/party-not-found.error.js';
import { PartyVisibilityPolicy } from '../../../domain/shared/services/party-visibility-policy.js';
import { PartyMediaAccessReader } from '../../shared/ports/party-media-access-reader.js';

@Injectable()
export class AuthorizePartyMediaUseCase {
  constructor(
    @Inject(PartyMediaAccessReader) private readonly reader: PartyMediaAccessReader,
    private readonly visibility: PartyVisibilityPolicy,
  ) {}
  async execute(partyId: string, assetId: string, userId: UserId): Promise<void> {
    const facts = await this.reader.read(partyId);
    if (
      !facts ||
      facts.hostId !== userId ||
      facts.currentAssetId !== assetId ||
      !this.visibility.decide(facts.phase, facts.roundState).question
    )
      throw new PartyNotFoundError({ partyId });
  }
}
