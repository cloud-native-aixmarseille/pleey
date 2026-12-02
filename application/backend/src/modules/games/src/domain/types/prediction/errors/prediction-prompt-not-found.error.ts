import { PredictionErrorCode } from '../enums/prediction-error-code.enum.js';
import { PredictionError } from './prediction.error.js';

export class PredictionPromptNotFoundError extends PredictionError {
  constructor(context?: Record<string, unknown>) {
    super(PredictionErrorCode.PROMPT_NOT_FOUND, context);
  }
}
