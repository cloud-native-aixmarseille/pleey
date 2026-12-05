import { type GameType } from '@pleey/domain/game';
import type { PartySettings } from '@pleey/domain/party';
import { PartyStagesNotAvailableError } from '../../errors/party-stages-not-available.error.js';
import type { PartyStageCatalogEntry } from '../../types/shared/entities/party-stage-catalog-entry.js';
import type { PlayedPartyContent } from '../entities/played-party-content.js';

export class PlayedContentPolicy {
  constructor(private readonly randomIndex: (maximum: number) => number) {}

  capture(
    gameType: GameType,
    authored: readonly PartyStageCatalogEntry[],
    settings: PartySettings,
  ): PlayedPartyContent {
    if (!authored.length) throw new PartyStagesNotAvailableError({ operation: 'capturePlayedContent' });
    const ordered = settings.randomizeStageOrder ? this.shuffle(authored) : authored;
    return {
      version: 1,
      gameType,
      stages: ordered.map((stage, stagePosition) => ({
        ...stage,
        stagePosition,
        actions:
          settings.randomizeOptionOrder && !stage.preserveActionOrder ? this.shuffle(stage.actions) : stage.actions,
      })),
    };
  }

  private shuffle<T>(values: readonly T[]): T[] {
    const result = [...values];
    for (let index = result.length - 1; index > 0; index--) {
      const target = this.randomIndex(index + 1);
      [result[index], result[target]] = [result[target], result[index]];
    }
    return result;
  }
}
