import type { GameId } from '@pleey/domain/game';
import type { PartyId, PartyPin } from '@pleey/domain/party';
import type { PartyPlayer } from '../../../domain/player/entities/party-player.js';

export interface JoinPartyResultDto {
  readonly guestCredential?: string;
  readonly gameId: GameId;
  readonly player: PartyPlayer;
  readonly partyId: PartyId;
  readonly pin: PartyPin;
}
