import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../../../shared/graphql/types/paginated.js';
import { QuizQuestionTypeObject } from './quiz-types.js';

const PaginatedQuizQuestionType = Paginated(QuizQuestionTypeObject);

@ObjectType()
export class QuizQuestionListType extends PaginatedQuizQuestionType {}
