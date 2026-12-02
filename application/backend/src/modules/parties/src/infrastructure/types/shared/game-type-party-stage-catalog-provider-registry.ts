import { Inject, Injectable } from '@nestjs/common';
import type { GameId } from '@pleey/domain/game';
import type { PartyStageId } from '@pleey/domain/party';
import type { PartyStageCatalogEntry } from '../../../domain/types/shared/entities/party-stage-catalog-entry.js';
import { AbstractGameTypeRegistry, type GameTypeBinding } from './abstract-game-type-registry.js';

export interface GameTypePartyStageCatalogProvider {
  findFirstStage(gameId: GameId): Promise<PartyStageCatalogEntry | null>;
  findNextStage(gameId: GameId, currentStageId: PartyStageId): Promise<PartyStageCatalogEntry | null>;
  findPreviousStage(gameId: GameId, currentStageId: PartyStageId): Promise<PartyStageCatalogEntry | null>;
  findStageById(gameId: GameId, stageId: PartyStageId): Promise<PartyStageCatalogEntry | null>;
  listStages(gameId: GameId): Promise<readonly PartyStageCatalogEntry[]>;
}

export const GAME_TYPE_PARTY_STAGE_CATALOG_PROVIDERS = Symbol('GAME_TYPE_PARTY_STAGE_CATALOG_PROVIDERS');

@Injectable()
export class GameTypePartyStageCatalogProviderRegistry extends AbstractGameTypeRegistry<GameTypePartyStageCatalogProvider> {
  constructor(
    @Inject(GAME_TYPE_PARTY_STAGE_CATALOG_PROVIDERS)
    bindings: readonly GameTypeBinding<GameTypePartyStageCatalogProvider>[],
  ) {
    super(bindings);
  }
}
