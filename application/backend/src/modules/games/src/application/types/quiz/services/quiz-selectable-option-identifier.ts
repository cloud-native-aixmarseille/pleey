import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { QuizSelectableOptionId } from '../../../../domain/types/quiz/entities/quiz-question.js';

@Injectable()
export class QuizSelectableOptionIdentifier extends UuidV7IdentifierParser<QuizSelectableOptionId> {
  constructor() {
    super('QuizSelectableOptionId');
  }
}
