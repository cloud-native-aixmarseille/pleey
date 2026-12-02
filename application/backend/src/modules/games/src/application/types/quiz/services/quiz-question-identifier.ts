import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { QuizQuestionId } from '../../../../domain/types/quiz/entities/quiz-question.js';

@Injectable()
export class QuizQuestionIdentifier extends UuidV7IdentifierParser<QuizQuestionId> {
  constructor() {
    super('QuizQuestionId');
  }
}
