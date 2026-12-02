import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { PredictionSelectableOptionId } from '../../../../domain/types/prediction/entities/prediction-prompt.js';

@Injectable()
export class PredictionSelectableOptionIdentifier extends UuidV7IdentifierParser<PredictionSelectableOptionId> {
  constructor() {
    super('PredictionSelectableOptionId');
  }
}
