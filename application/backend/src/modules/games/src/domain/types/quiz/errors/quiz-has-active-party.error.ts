import { QuizErrorCode } from '../enums/quiz-error-code.enum.js';
import { QuizError } from './quiz.error.js';

export class QuizHasActivePartyError extends QuizError {
  constructor(context?: Record<string, unknown>) {
    super(QuizErrorCode.QUIZ_HAS_ACTIVE_PARTY, context);
  }
}
