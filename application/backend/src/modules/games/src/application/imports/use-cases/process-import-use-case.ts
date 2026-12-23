import { Inject, Injectable } from '@nestjs/common';
import { isDomainError } from '@pleey/backend-primitives/errors';
import { GameType } from '@pleey/domain/game';
import type { ImportSubmissionId } from '../../../domain/imports/entities/import-submission.js';
import { ImportSubmissionPolicy } from '../../../domain/imports/services/import-submission-policy.js';
import { PredictionImportPromptMapper } from '../../types/prediction/services/prediction-import-prompt-mapper.js';
import { QuizImportQuestionMapper } from '../../types/quiz/services/quiz-import-question-mapper.js';
import { ImportInputStore } from '../ports/import-input-store.js';
import { IMPORT_PROCESSING_LIMITS, type ImportProcessingLimits } from '../ports/import-processing-limits.js';
import { type ImportPublication, ImportSubmissionStore } from '../ports/import-submission-store.js';

@Injectable()
export class ProcessImportUseCase {
  constructor(
    @Inject(ImportSubmissionStore) private readonly submissions: ImportSubmissionStore,
    @Inject(ImportInputStore) private readonly inputs: ImportInputStore,
    private readonly quizzes: QuizImportQuestionMapper,
    private readonly predictions: PredictionImportPromptMapper,
    private readonly policy: ImportSubmissionPolicy,
    @Inject(IMPORT_PROCESSING_LIMITS) private readonly limits: ImportProcessingLimits,
  ) {}

  async execute(id: ImportSubmissionId, signal?: AbortSignal): Promise<void> {
    try {
      signal?.throwIfAborted();
      const submission = await this.submissions.begin(id);
      if (!submission) return;
      const source = await this.inputs.open(submission.input, submission.fileName, signal);
      let publication: ImportPublication;
      if (submission.gameType === GameType.Quiz) {
        const questions = await this.quizzes.map(source);
        this.policy.assertItemCount(questions.length, this.limits.maximumItems);
        publication = { gameType: GameType.Quiz, questions };
      } else {
        const prompts = await this.predictions.map(source);
        this.policy.assertItemCount(prompts.length, this.limits.maximumItems);
        publication = { gameType: GameType.Prediction, prompts };
      }
      signal?.throwIfAborted();
      await this.submissions.publish(id, publication);
    } catch (error) {
      if (isDomainError(error)) {
        const itemIndex = error.context?.itemIndex;
        await this.submissions.fail(
          id,
          error.code,
          typeof itemIndex === 'number' && Number.isSafeInteger(itemIndex) && itemIndex >= 0
            ? { itemIndex }
            : undefined,
        );
        return;
      }
      // Technical failures remain retryable under the native queue's policy.
      throw error;
    }
  }
}
