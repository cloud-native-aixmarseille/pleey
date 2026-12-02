import { type PlayerPartyObservation, type PlayerPartyObservationPlayer } from '@pleey/backend-parties/domain';
import type { GameType } from '@pleey/domain/game';
import type { HostPartyPermissions } from '@pleey/domain/party';

export interface PartyObservationPlayerMessage extends PlayerPartyObservationPlayer {
  readonly isCurrentPlayer: boolean;
  readonly isLive: boolean;
}

type PartyObservationMessageBase = Pick<
  PlayerPartyObservation,
  'partyId' | 'pin' | 'status' | 'settings' | 'context' | 'host' | 'themeDocument'
> & {
  readonly gameType: GameType;
  readonly players: readonly PartyObservationPlayerMessage[];
};

export type HostPartyObservationMessage = PartyObservationMessageBase & {
  readonly isObserverHost: true;
  readonly permissions: HostPartyPermissions;
};

export type PlayerPartyObservationMessage = PartyObservationMessageBase & {
  readonly isObserverHost: false;
};

export type PartyObservationMessage = HostPartyObservationMessage | PlayerPartyObservationMessage;
