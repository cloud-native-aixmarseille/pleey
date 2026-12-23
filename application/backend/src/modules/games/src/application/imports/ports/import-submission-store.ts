import type { GameType } from '@pleey/domain/game';
import type {
  ImportFailureDetails,
  ImportInput,
  ImportSubmission,
  ImportSubmissionId,
  ImportSubmissionRequest,
} from '../../../domain/imports/entities/import-submission.js';
import type { PredictionPromptCreationData } from '../../../domain/types/prediction/ports/prediction-prompt.repository.js';
import type { QuizQuestionCreationData } from '../../../domain/types/quiz/ports/quiz-question.repository.js';

export type ImportPublication =
  | { readonly gameType: typeof GameType.Quiz; readonly questions: readonly QuizQuestionCreationData[] }
  | { readonly gameType: typeof GameType.Prediction; readonly prompts: readonly PredictionPromptCreationData[] };

export abstract class ImportSubmissionStore {
  abstract accept(request: ImportSubmissionRequest, input: ImportInput): Promise<ImportSubmission>;
  abstract find(id: ImportSubmissionId): Promise<ImportSubmission | null>;
  abstract begin(id: ImportSubmissionId): Promise<ImportSubmission | null>;
  abstract publish(id: ImportSubmissionId, publication: ImportPublication): Promise<ImportSubmission>;
  abstract fail(id: ImportSubmissionId, code: string, details?: ImportFailureDetails): Promise<void>;
}
