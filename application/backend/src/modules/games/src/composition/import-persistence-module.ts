import { Module } from '@nestjs/common';
import { UserIdentifier } from '@pleey/backend-identity/api';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import { WorkspacePublicationAccessModule } from '@pleey/backend-workspaces/persistence';
import { ImportSubmissionIdentifier } from '../application/imports/import-submission-identifier.js';
import { ImportSubmissionStore } from '../application/imports/ports/import-submission-store.js';
import { GameIdentifier } from '../application/shared/services/identifiers/game-identifier.js';
import { GameTypeIdentifier } from '../application/types/shared/services/game-type-identifier.js';
import { GameTypeParser } from '../application/types/shared/services/game-type-parser.js';
import { ImportSubmissionPolicy } from '../domain/imports/services/import-submission-policy.js';
import { DrizzleImportSubmissions } from '../infrastructure/imports/drizzle-import-submissions.js';
import { DrizzlePredictionManagementRepository } from '../infrastructure/types/prediction/drizzle-prediction-management.repository.js';
import { DrizzleQuizManagementRepository } from '../infrastructure/types/quiz/drizzle-quiz-management.repository.js';

@Module({
  imports: [WorkspacePublicationAccessModule],
  providers: [
    UserIdentifier,
    ProjectIdentifier,
    GameIdentifier,
    GameTypeIdentifier,
    GameTypeParser,
    ImportSubmissionIdentifier,
    ImportSubmissionPolicy,
    DrizzleImportSubmissions,
    DrizzleQuizManagementRepository,
    DrizzlePredictionManagementRepository,
    { provide: ImportSubmissionStore, useExisting: DrizzleImportSubmissions },
  ],
  exports: [ImportSubmissionStore, ImportSubmissionIdentifier, ImportSubmissionPolicy],
})
export class ImportPersistenceModule {}
