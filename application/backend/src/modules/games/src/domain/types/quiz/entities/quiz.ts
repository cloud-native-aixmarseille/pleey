import type { GameId, GameTypeId } from '@pleey/domain/game';
import { type ProjectId } from '@pleey/domain/project';
import { QuizHasPartiesError } from '../errors/quiz-has-parties.error.js';

export type QuizId = GameTypeId;

export class Quiz {
  static assertDeletable(gameId: string, hasParties: boolean): void {
    if (hasParties) throw new QuizHasPartiesError({ gameId });
  }

  constructor(
    readonly id: QuizId,
    readonly gameId: GameId,
    readonly projectId: ProjectId,
    readonly title: string,
    readonly description: string | null,
    readonly createdAt: Date,
    readonly questionCount: number,
  ) {}
}
