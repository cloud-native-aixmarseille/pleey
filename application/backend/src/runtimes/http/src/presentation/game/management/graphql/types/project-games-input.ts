import { Field, ID, InputType } from '@nestjs/graphql';
import { GameSortDirection, GameSortField } from '@pleey/domain/game';
import { ArrayUnique, IsArray, IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { PaginationInput } from '../../../../shared/graphql/types/pagination-input.js';

@InputType()
export class ProjectGamesInput extends PaginationInput {
  @Field(() => ID)
  @IsString()
  @IsNotEmpty()
  projectId!: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  search?: string;

  @Field(() => [String], { nullable: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  types?: string[];

  @Field(() => String, { defaultValue: GameSortField.CreatedAt })
  @IsEnum(GameSortField)
  sortField: GameSortField = GameSortField.CreatedAt;

  @Field(() => String, { defaultValue: GameSortDirection.Desc })
  @IsEnum(GameSortDirection)
  sortDirection: GameSortDirection = GameSortDirection.Desc;
}
