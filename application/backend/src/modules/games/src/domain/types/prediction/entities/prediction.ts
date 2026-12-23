import type { GameId, GameTypeId } from '@pleey/domain/game';
import { type ProjectId } from '@pleey/domain/project';
import { PredictionHasPartiesError } from '../errors/prediction-has-parties.error.js';

export type PredictionId = GameTypeId;

export class Prediction {
  static assertDeletable(gameId: string, hasParties: boolean): void {
    if (hasParties) throw new PredictionHasPartiesError({ gameId });
  }

  constructor(
    readonly id: PredictionId,
    readonly gameId: GameId,
    readonly projectId: ProjectId,
    readonly title: string,
    readonly description: string | null,
    readonly createdAt: Date,
    readonly promptCount: number,
  ) {}
}
