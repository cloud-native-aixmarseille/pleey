import type { GameId } from '@pleey/domain/game';
import type { PartyId, PartySettings, PartyStageId } from '@pleey/domain/party';
import type { PartyStageCatalogEntry } from '../../../../domain/types/shared/entities/party-stage-catalog-entry.js';

export interface PartyStageCatalogQueryOptions {
  readonly partyId?: PartyId;
  readonly settings?: PartySettings;
}

export abstract class PartyStageCatalogPort {
  abstract findStageById(
    gameId: GameId,
    stageId: PartyStageId,
    options?: PartyStageCatalogQueryOptions,
  ): Promise<PartyStageCatalogEntry | null>;

  abstract findFirstStage(
    gameId: GameId,
    options?: PartyStageCatalogQueryOptions,
  ): Promise<PartyStageCatalogEntry | null>;

  abstract findNextStage(
    gameId: GameId,
    currentStageId: PartyStageId,
    options?: PartyStageCatalogQueryOptions,
  ): Promise<PartyStageCatalogEntry | null>;

  abstract findPreviousStage(
    gameId: GameId,
    currentStageId: PartyStageId,
    options?: PartyStageCatalogQueryOptions,
  ): Promise<PartyStageCatalogEntry | null>;

  abstract listStages(
    gameId: GameId,
    options?: PartyStageCatalogQueryOptions,
  ): Promise<readonly PartyStageCatalogEntry[]>;
}
