import { Field, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import type { ImportSubmission } from '@pleey/backend-games/domain';
import { GameType } from '@pleey/domain/game';
import { ProcessingStatus } from '@pleey/domain/processing';
import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ProcessingStatusType } from '../../../shared/graphql/processing-status-type.js';
import { ImportPlayableContentInputBase } from '../../types/shared/graphql/import-playable-content-inputs.js';

@InputType()
export class SubmitImportInput extends ImportPlayableContentInputBase {
  @Field(() => ID)
  @IsUUID('7')
  submissionId!: string;

  @Field(() => ID)
  @IsUUID('7')
  projectId!: string;

  @Field(() => String)
  @IsEnum(GameType)
  gameType!: GameType;

  @Field()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title!: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;
}

@ObjectType()
export class ImportSubmissionType {
  @Field(() => ID) id!: string;
  @Field(() => ID) projectId!: string;
  @Field() gameType!: string;
  @Field() title!: string;
  @Field(() => String, { nullable: true }) description!: string | null;
  @Field() fileName!: string;
  @Field(() => ProcessingStatusType) status!: ProcessingStatus;
  @Field(() => ID, { nullable: true }) resultGameId!: string | null;
  @Field(() => ID, { nullable: true }) resultDefinitionId!: string | null;
  @Field(() => String, { nullable: true }) failureCode!: string | null;
  @Field(() => Int, { nullable: true }) failureItemIndex!: number | null;
  @Field(() => Date) createdAt!: Date;
  @Field(() => Date, { nullable: true }) completedAt!: Date | null;
}

/** Never serialize private input references or native job metadata. */
export function importSubmissionResponse(submission: ImportSubmission): ImportSubmissionType {
  return {
    id: submission.id,
    projectId: submission.projectId,
    gameType: submission.gameType,
    title: submission.title,
    description: submission.description,
    fileName: submission.fileName,
    status: submission.status,
    resultGameId: submission.resultGameId,
    resultDefinitionId: submission.resultDefinitionId,
    failureCode: submission.failureCode,
    failureItemIndex: submission.failureDetails?.itemIndex ?? null,
    createdAt: submission.createdAt,
    completedAt: submission.completedAt,
  };
}
