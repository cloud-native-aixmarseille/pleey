import { InputType } from '@nestjs/graphql';
import { PaginationInput } from '../../../shared/graphql/types/pagination-input.js';

@InputType()
export class UserGameHistoryInput extends PaginationInput {}
