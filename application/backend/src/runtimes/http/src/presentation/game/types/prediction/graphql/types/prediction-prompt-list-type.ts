import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../../../shared/graphql/types/paginated.js';
import { PredictionPromptType } from './prediction-types.js';

const PaginatedPredictionPromptType = Paginated(PredictionPromptType);

@ObjectType()
export class PredictionPromptListType extends PaginatedPredictionPromptType {}
