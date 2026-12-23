import { Inject, Injectable } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { Capability } from '@pleey/domain/capabilities';
import type { ImportSubmission, ImportSubmissionRequest } from '../../../domain/imports/entities/import-submission.js';
import { ImportSubmissionErrorCode } from '../../../domain/imports/enums/import-submission-error-code.enum.js';
import { ImportSubmissionError } from '../../../domain/imports/errors/import-submission.error.js';
import { ImportInputStore, type ImportUploadSource } from '../ports/import-input-store.js';
import { ImportSubmissionStore } from '../ports/import-submission-store.js';

@Injectable()
export class SubmitImportUseCase {
  constructor(
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
    private readonly access: ProjectAccessService,
    @Inject(ImportInputStore) private readonly inputs: ImportInputStore,
    @Inject(ImportSubmissionStore) private readonly submissions: ImportSubmissionStore,
  ) {}
  async execute(
    request: Omit<ImportSubmissionRequest, 'fileName'>,
    source: ImportUploadSource,
  ): Promise<ImportSubmission> {
    this.capabilities.require(Capability.IMPORTS);
    await this.access.assertCanManageProject(request.projectId, request.userId);
    if (source.fileName.length < 1 || source.fileName.length > 255)
      throw new ImportSubmissionError(ImportSubmissionErrorCode.INVALID_INPUT);
    const input = await this.inputs.stage(source);
    return this.submissions.accept({ ...request, fileName: source.fileName }, input);
  }
}
