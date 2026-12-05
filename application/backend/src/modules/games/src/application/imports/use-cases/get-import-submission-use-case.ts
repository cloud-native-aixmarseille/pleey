import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { UserId } from '@pleey/domain/identity';
import type { ImportSubmission, ImportSubmissionId } from '../../../domain/imports/entities/import-submission.js';
import { ImportSubmissionErrorCode } from '../../../domain/imports/enums/import-submission-error-code.enum.js';
import { ImportSubmissionError } from '../../../domain/imports/errors/import-submission.error.js';
import { ImportSubmissionStore } from '../ports/import-submission-store.js';

@Injectable()
export class GetImportSubmissionUseCase {
  constructor(
    @Inject(ImportSubmissionStore) private readonly submissions: ImportSubmissionStore,
    private readonly access: ProjectAccessService,
  ) {}
  async execute(id: ImportSubmissionId, userId: UserId): Promise<ImportSubmission> {
    const submission = await this.submissions.find(id);
    if (!submission || submission.userId !== userId)
      throw new ImportSubmissionError(ImportSubmissionErrorCode.NOT_FOUND);
    await this.access.assertCanManageProject(submission.projectId, userId);
    return submission;
  }
}
