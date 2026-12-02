import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { PredictionPromptId } from '../../../../domain/types/prediction/entities/prediction-prompt.js';

@Injectable()
export class PredictionPromptIdentifier extends UuidV7IdentifierParser<PredictionPromptId> {
  constructor() {
    super('PredictionPromptId');
  }
}
