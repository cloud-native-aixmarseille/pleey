import { UnauthorizedException, UseGuards } from '@nestjs/common';
import { Args, Context, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import {
  GetImportSubmissionUseCase,
  ImportSubmissionIdentifier,
  SubmitImportUseCase,
} from '@pleey/backend-games/application';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import type { UserId } from '@pleey/domain/identity';
import { RegisteredAccountGuard } from '../../../identity/shared/guards/registered-account-guard.js';
import { PlayableContentUploadReader } from '../../types/shared/graphql/playable-content-upload-reader.js';
import { ImportSubmissionType, importSubmissionResponse, SubmitImportInput } from './import-submission-types.js';

type ImportContext = { req?: { user?: { id: UserId } }; user?: { id: UserId } };

@Resolver()
@UseGuards(RegisteredAccountGuard)
export class ImportSubmissionResolver {
  constructor(
    private readonly submit: SubmitImportUseCase,
    private readonly inspect: GetImportSubmissionUseCase,
    private readonly identifiers: ImportSubmissionIdentifier,
    private readonly projects: ProjectIdentifier,
    private readonly uploads: PlayableContentUploadReader,
  ) {}

  @Mutation(() => ImportSubmissionType)
  async submitImport(
    @Args('input') input: SubmitImportInput,
    @Context() context: ImportContext,
  ): Promise<ImportSubmissionType> {
    const source = await this.uploads.read(input.file);
    const submission = await this.submit.execute(
      {
        id: this.identifiers.parse(input.submissionId),
        projectId: this.projects.parse(input.projectId),
        userId: this.user(context),
        gameType: input.gameType,
        title: input.title,
        description: input.description ?? null,
      },
      source,
    );
    return importSubmissionResponse(submission);
  }

  @Query(() => ImportSubmissionType)
  async importSubmission(
    @Args('submissionId', { type: () => ID }) id: string,
    @Context() context: ImportContext,
  ): Promise<ImportSubmissionType> {
    return importSubmissionResponse(await this.inspect.execute(this.identifiers.parse(id), this.user(context)));
  }

  private user(context: ImportContext): UserId {
    const user = context.req?.user ?? context.user;
    if (!user) throw new UnauthorizedException();
    return user.id;
  }
}
