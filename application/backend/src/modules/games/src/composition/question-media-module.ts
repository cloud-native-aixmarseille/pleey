import { Module } from '@nestjs/common';
import { WorkspacePublicationAccessModule } from '@pleey/backend-workspaces/persistence';
import { QuestionMediaPolicy } from '../domain/types/quiz/services/question-media-policy.js';
import { DrizzleQuestionMediaReferences } from '../infrastructure/drizzle-question-media-references.js';
import { DrizzleQuestionMediaPublication } from '../infrastructure/types/quiz/drizzle-question-media-publication.js';
@Module({
  imports: [WorkspacePublicationAccessModule],
  providers: [QuestionMediaPolicy, DrizzleQuestionMediaPublication, DrizzleQuestionMediaReferences],
  exports: [DrizzleQuestionMediaPublication, DrizzleQuestionMediaReferences],
})
export class QuestionMediaModule {}
