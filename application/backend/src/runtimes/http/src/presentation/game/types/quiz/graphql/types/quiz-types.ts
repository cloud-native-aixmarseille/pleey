import { Field, GraphQLISODateTime, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { QuizQuestionKind as QuizQuestionType } from '@pleey/domain/game';
import { SelectableOptionType } from '../../../shared/graphql/selectable-option-types.js';

registerEnumType(QuizQuestionType, {
  name: 'QuizQuestionType',
});

@ObjectType()
export class QuizQuestionMediaType {
  @Field(() => ID)
  id!: string;

  @Field(() => GraphQLISODateTime)
  expiresAt!: Date;

  @Field()
  mimeType!: string;

  @Field()
  uri!: string;
}

@ObjectType()
export class QuizType {
  @Field(() => ID)
  quizId!: string;

  @Field(() => ID)
  gameId!: string;

  @Field()
  type!: string;

  @Field()
  title!: string;

  @Field(() => String, { nullable: true })
  description!: string | null;

  @Field()
  createdAt!: Date;

  @Field(() => Int)
  questionCount!: number;
}

@ObjectType()
export class QuizQuestionTypeObject {
  @Field(() => ID)
  id!: string;

  @Field(() => ID)
  quizId!: string;

  @Field(() => Int)
  position!: number;

  @Field()
  questionText!: string;

  @Field(() => QuizQuestionType)
  type!: QuizQuestionType;

  @Field(() => Int, { nullable: true })
  timeLimit!: number | null;

  @Field(() => Int)
  points!: number;

  @Field(() => QuizQuestionMediaType, { nullable: true })
  media!: QuizQuestionMediaType | null;

  @Field(() => [SelectableOptionType])
  answers!: SelectableOptionType[];
}
