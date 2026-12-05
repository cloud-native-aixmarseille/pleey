import { Module } from '@nestjs/common';
import { GetImportSubmissionUseCase, ImportInputStore, SubmitImportUseCase } from '@pleey/backend-games/application';
import { ImportPersistenceModule, StoredImportInputs } from '@pleey/backend-games/infrastructure';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import { ImportSubmissionResolver } from '../../../../presentation/game/imports/graphql/import-submission-resolver.js';
import { PlayableContentUploadReader } from '../../../../presentation/game/types/shared/graphql/playable-content-upload-reader.js';
import { OrganizationAccessModule } from '../../organization/organization-access-module.js';
import { SharedServicesModule } from '../../shared/shared-services.module.js';

@Module({
  imports: [OrganizationAccessModule, SharedServicesModule, ImportPersistenceModule],
  providers: [
    SubmitImportUseCase,
    GetImportSubmissionUseCase,
    ProjectIdentifier,
    StoredImportInputs,
    { provide: ImportInputStore, useExisting: StoredImportInputs },
    PlayableContentUploadReader,
    ImportSubmissionResolver,
  ],
})
export class ImportSubmissionModule {}
