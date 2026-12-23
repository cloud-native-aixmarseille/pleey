import { Field, InputType, Int } from '@nestjs/graphql';
import { PARTY_READING_TIME_LIMITS } from '@pleey/domain/party';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

@InputType()
export class PartySettingsInput {
  @Field(() => Int, { nullable: true })
  @IsInt()
  @Min(PARTY_READING_TIME_LIMITS.min)
  @Max(PARTY_READING_TIME_LIMITS.max)
  @IsOptional()
  questionReadingTimeSeconds?: number;

  @Field(() => Boolean, { nullable: true })
  @IsBoolean()
  @IsOptional()
  allowJoiningAfterStart?: boolean;

  @Field(() => Boolean, { nullable: true })
  @IsBoolean()
  @IsOptional()
  allowOptionChangeAfterVoting?: boolean;

  @Field(() => Boolean, { nullable: true })
  @IsBoolean()
  @IsOptional()
  randomizeOptionOrder?: boolean;

  @Field(() => Boolean, { nullable: true })
  @IsBoolean()
  @IsOptional()
  randomizeStageOrder?: boolean;
}
