import type { GameId, GameTypeId } from '@pleey/domain/game';
import { type ProjectId } from '@pleey/domain/project';

export type PredictionId = GameTypeId;

export class Prediction {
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
