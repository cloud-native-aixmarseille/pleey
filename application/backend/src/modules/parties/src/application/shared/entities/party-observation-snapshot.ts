import type { GameType } from '@pleey/domain/game';
import type { HostPartyPermissions } from '@pleey/domain/party';
import type { HostPartyObservation } from '../../../domain/host/entities/host-party-observation.js';
import type { PlayerPartyObservation } from '../../../domain/player/entities/player-party-observation.js';

export interface PartyObservationSnapshot {
  readonly hostPermissions: HostPartyPermissions;
  readonly gameType: GameType;
  readonly hostObservation: HostPartyObservation;
  readonly playerObservation: PlayerPartyObservation;
}
