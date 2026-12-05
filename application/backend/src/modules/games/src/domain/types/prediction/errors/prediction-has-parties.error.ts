import { PredictionErrorCode } from '../enums/prediction-error-code.enum.js';
import { PredictionError } from './prediction.error.js';

export class PredictionHasPartiesError extends PredictionError {
  constructor(context?: Record<string, unknown>) {
    super(PredictionErrorCode.PREDICTION_HAS_PARTIES, context);
  }
}
