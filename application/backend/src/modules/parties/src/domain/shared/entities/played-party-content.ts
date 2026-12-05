import type { GameType } from '@pleey/domain/game';
import type { PartyStageCatalogEntry } from '../../types/shared/entities/party-stage-catalog-entry.js';

/** Immutable business content, not a Colyseus state serialization or an authoring reference. */
export interface PlayedPartyContent {
  readonly version: 1;
  readonly gameType: GameType;
  readonly stages: readonly PartyStageCatalogEntry[];
}
