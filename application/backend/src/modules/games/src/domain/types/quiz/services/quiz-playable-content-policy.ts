import { QuizQuestionKind } from '@pleey/domain/game';
import type { PlayableContentStage } from '../../../management/value-objects/playable-content-stage.js';
export class QuizPlayableContentPolicy {
  quizStage(
    stage: Omit<PlayableContentStage, 'actions'> & {
      readonly actions: readonly (PlayableContentStage['actions'][number] & { readonly position: number })[];
    },
    kind: QuizQuestionKind,
  ): PlayableContentStage {
    const trueFalse = kind === QuizQuestionKind.TrueFalse;
    return {
      ...stage,
      preserveActionOrder: trueFalse,
      actions: stage.actions.map(({ position, ...action }) => ({
        ...action,
        ...(trueFalse ? { booleanValue: position === 0 } : {}),
      })),
    };
  }
}
