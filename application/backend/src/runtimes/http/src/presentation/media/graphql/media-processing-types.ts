import { Field, ID, InputType, ObjectType, registerEnumType } from '@nestjs/graphql';
import type { MediaProcessingSubmission } from '@pleey/backend-media/contracts';
import { MediaProcessingPurpose } from '@pleey/domain/media';
import type { ProcessingStatus } from '@pleey/domain/processing';
import { IsDefined, IsUUID } from 'class-validator';
import { GraphQLUpload } from 'graphql-upload-minimal';
import type { GraphqlUploadFile } from '../../shared/graphql/graphql-upload-reader.js';
import { ProcessingStatusType } from '../../shared/graphql/processing-status-type.js';

registerEnumType(MediaProcessingPurpose, { name: 'MediaProcessingPurpose' });
@InputType({ isAbstract: true })
class SubmitMediaInput {
  @Field(() => ID) @IsUUID('7') submissionId!: string;
  @Field(() => GraphQLUpload) @IsDefined() file!: Promise<GraphqlUploadFile>;
}
@InputType()
export class SubmitQuestionMediaInput extends SubmitMediaInput {
  @Field(() => ID) @IsUUID('7') questionId!: string;
}
@InputType()
export class SubmitThemeAssetInput extends SubmitMediaInput {
  @Field(() => ID) @IsUUID('7') organizationId!: string;
}
@ObjectType()
export class MediaProcessingSubmissionType {
  @Field(() => ID) id!: string;
  @Field(() => ID) organizationId!: string;
  @Field(() => MediaProcessingPurpose) purpose!: MediaProcessingPurpose;
  @Field(() => ID, { nullable: true }) questionId!: string | null;
  @Field() fileName!: string;
  @Field(() => ProcessingStatusType) status!: ProcessingStatus;
  @Field(() => ID, { nullable: true }) resultAssetId!: string | null;
  @Field(() => String, { nullable: true }) failureCode!: string | null;
  @Field(() => Date) createdAt!: Date;
  @Field(() => Date, { nullable: true }) completedAt!: Date | null;
}
export function mediaProcessingResponse(submission: MediaProcessingSubmission): MediaProcessingSubmissionType {
  return {
    id: submission.id,
    organizationId: submission.organizationId,
    purpose: submission.target.purpose,
    questionId: submission.target.purpose === MediaProcessingPurpose.QUESTION ? submission.target.questionId : null,
    fileName: submission.fileName,
    status: submission.status,
    resultAssetId: submission.resultAssetId,
    failureCode: submission.failureCode,
    createdAt: submission.createdAt,
    completedAt: submission.completedAt,
  };
}
