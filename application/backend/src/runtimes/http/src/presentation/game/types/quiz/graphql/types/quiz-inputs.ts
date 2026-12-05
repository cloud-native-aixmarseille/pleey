import { Field, ID, InputType, Int } from '@nestjs/graphql';
import { PLAYABLE_CONTENT_LIMITS, QuizQuestionKind as QuizQuestionType } from '@pleey/domain/game';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { SelectableOptionInput } from '../../../shared/graphql/selectable-option-types.js';

@InputType()
export class CreateQuizInput {
  @Field(() => ID)
  @IsString()
  @IsNotEmpty()
  projectId!: string;

  @Field()
  @IsString()
  @MaxLength(160)
  title!: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;
}

@InputType()
export class UpdateQuizInput {
  @Field()
  @IsString()
  @MaxLength(160)
  title!: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;
}

@InputType()
export class CreateQuizQuestionInput {
  @Field(() => ID)
  @IsString()
  @IsNotEmpty()
  quizId!: string;

  @Field(() => Int, { nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @Field()
  @IsString()
  @MaxLength(500)
  questionText!: string;

  @Field(() => QuizQuestionType)
  @IsEnum(QuizQuestionType)
  type!: QuizQuestionType;

  @Field(() => Int, { nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(PLAYABLE_CONTENT_LIMITS.minTimeLimitSeconds)
  timeLimit!: number | null;

  @Field(() => Int)
  @IsInt()
  @Min(0)
  points!: number;

  @Field(() => [SelectableOptionInput])
  @IsArray()
  @ArrayMinSize(PLAYABLE_CONTENT_LIMITS.minOptions)
  @ArrayMaxSize(PLAYABLE_CONTENT_LIMITS.maxOptions)
  @ValidateNested({ each: true })
  @Type(() => SelectableOptionInput)
  answers!: SelectableOptionInput[];
}

@InputType()
export class UpdateQuizQuestionInput {
  @Field(() => Int, { nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @Field()
  @IsString()
  @MaxLength(500)
  questionText!: string;

  @Field(() => QuizQuestionType)
  @IsEnum(QuizQuestionType)
  type!: QuizQuestionType;

  @Field(() => Int, { nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(PLAYABLE_CONTENT_LIMITS.minTimeLimitSeconds)
  timeLimit!: number | null;

  @Field(() => Int)
  @IsInt()
  @Min(0)
  points!: number;

  @Field(() => [SelectableOptionInput])
  @IsArray()
  @ArrayMinSize(PLAYABLE_CONTENT_LIMITS.minOptions)
  @ArrayMaxSize(PLAYABLE_CONTENT_LIMITS.maxOptions)
  @ValidateNested({ each: true })
  @Type(() => SelectableOptionInput)
  answers!: SelectableOptionInput[];

  @Field(() => Boolean, { nullable: true })
  @IsOptional()
  @IsBoolean()
  clearMedia?: boolean;
}
