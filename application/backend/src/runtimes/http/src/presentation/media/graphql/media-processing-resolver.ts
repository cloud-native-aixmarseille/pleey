import { UnauthorizedException, UseGuards } from '@nestjs/common';
import { Args, Context, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { QuizQuestionIdentifier } from '@pleey/backend-games/application';
import {
  GetMediaProcessingUseCase,
  MediaProcessingSubmissionIdentifier,
  SubmitMediaProcessingUseCase,
} from '@pleey/backend-media/application';
import { OrganizationIdentifier } from '@pleey/backend-workspaces/api';
import { QuestionMediaTarget } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { ThemeMediaTarget } from '@pleey/domain/theme';
import { RegisteredAccountGuard } from '../../identity/shared/guards/registered-account-guard.js';
import {
  MediaProcessingSubmissionType,
  mediaProcessingResponse,
  SubmitQuestionMediaInput,
  SubmitThemeAssetInput,
} from './media-processing-types.js';
import { MediaProcessingUploadReader } from './media-processing-upload-reader.js';

type MediaContext = { req?: { user?: { id: UserId } }; user?: { id: UserId } };
@Resolver()
@UseGuards(RegisteredAccountGuard)
export class MediaProcessingResolver {
  constructor(
    private readonly submit: SubmitMediaProcessingUseCase,
    private readonly inspect: GetMediaProcessingUseCase,
    private readonly identifiers: MediaProcessingSubmissionIdentifier,
    private readonly questions: QuizQuestionIdentifier,
    private readonly organizations: OrganizationIdentifier,
    private readonly uploads: MediaProcessingUploadReader,
  ) {}
  @Mutation(() => MediaProcessingSubmissionType)
  async submitQuestionMedia(
    @Args('input') input: SubmitQuestionMediaInput,
    @Context() context: MediaContext,
  ): Promise<MediaProcessingSubmissionType> {
    return mediaProcessingResponse(
      await this.submit.execute(
        {
          id: this.identifiers.parse(input.submissionId),
          userId: this.user(context),
          target: { kind: QuestionMediaTarget.QUESTION, resourceId: this.questions.parse(input.questionId) },
        },
        this.uploads.source(input.file),
      ),
    );
  }
  @Mutation(() => MediaProcessingSubmissionType)
  async submitThemeAsset(
    @Args('input') input: SubmitThemeAssetInput,
    @Context() context: MediaContext,
  ): Promise<MediaProcessingSubmissionType> {
    return mediaProcessingResponse(
      await this.submit.execute(
        {
          id: this.identifiers.parse(input.submissionId),
          userId: this.user(context),
          target: {
            kind: ThemeMediaTarget.ASSET,
            resourceId: this.organizations.parse(input.organizationId),
          },
        },
        this.uploads.source(input.file),
      ),
    );
  }
  @Query(() => MediaProcessingSubmissionType)
  async mediaProcessingSubmission(
    @Args('submissionId', { type: () => ID }) id: string,
    @Context() context: MediaContext,
  ): Promise<MediaProcessingSubmissionType> {
    return mediaProcessingResponse(await this.inspect.execute(this.identifiers.parse(id), this.user(context)));
  }
  private user(context: MediaContext): UserId {
    const user = context.req?.user ?? context.user;
    if (!user) throw new UnauthorizedException();
    return user.id;
  }
}
