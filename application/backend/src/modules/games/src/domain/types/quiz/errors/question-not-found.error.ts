import { QuizErrorCode } from '../enums/quiz-error-code.enum.js';
import { QuizError } from './quiz.error.js';

export class QuestionNotFoundError extends QuizError {
  constructor(context?: Record<string, unknown>) {
    super(QuizErrorCode.QUESTION_NOT_FOUND, context);
  }
}
