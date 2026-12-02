import { QuizErrorCode } from '../enums/quiz-error-code.enum.js';
import { QuizError } from './quiz.error.js';

export class QuizImportInvalidFileError extends QuizError {
  constructor(context?: Record<string, unknown>) {
    super(QuizErrorCode.QUIZ_IMPORT_INVALID_FILE, context);
  }
}
