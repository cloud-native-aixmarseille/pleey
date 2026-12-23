import { Injectable } from '@nestjs/common';
import { GameIdentifier } from '@pleey/backend-games/api';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { PartyRole, PartyStatus } from '@pleey/domain/party';
import { PartyIdentifier } from '../../application/shared/services/identifiers/party-identifier.js';
import { PartyPinIdentifier } from '../../application/shared/services/identifiers/party-pin-identifier.js';
import type { PartySummary } from '../../domain/shared/entities/party-summary.js';

@Injectable()
export class PartySummaryMapper {
  constructor(
    private readonly parties: PartyIdentifier,
    private readonly pins: PartyPinIdentifier,
    private readonly games: GameIdentifier,
  ) {}
  map(
    record: { id: string; gameId: string; pin: string; status: string; hostId: string; createdAt: Date },
    userId: string,
  ): PartySummary {
    const status = PartyStatus[record.status.toUpperCase() as keyof typeof PartyStatus];
    if (!status) throw new OperationalError('INVALID_PERSISTED_PARTY_STATUS');
    return {
      partyId: this.parties.parse(record.id),
      gameId: this.games.parse(record.gameId),
      pin: this.pins.parse(record.pin),
      status,
      createdAt: record.createdAt,
      role: record.hostId === userId ? PartyRole.HOST : PartyRole.PLAYER,
    };
  }
}
