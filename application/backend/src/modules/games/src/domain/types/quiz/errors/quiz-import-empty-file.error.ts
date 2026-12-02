import { QuizErrorCode } from '../enums/quiz-error-code.enum.js';
import { QuizError } from './quiz.error.js';

export class QuizImportEmptyFileError extends QuizError {
  constructor(context?: Record<string, unknown>) {
    super(QuizErrorCode.QUIZ_IMPORT_EMPTY_FILE, context);
  }
}
