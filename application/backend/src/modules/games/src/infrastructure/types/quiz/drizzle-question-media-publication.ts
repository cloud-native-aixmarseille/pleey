import { Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { games, questions, quizzes } from '@pleey/backend-database/schema';
import { MediaProcessingError } from '@pleey/backend-media/contracts';
import type { LockedMediaPublication, MediaPublication } from '@pleey/backend-media/persistence';
import { DrizzleWorkspacePublicationAccess } from '@pleey/backend-workspaces/persistence';
import { QuestionMediaTarget } from '@pleey/domain/game';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { eq } from 'drizzle-orm';
import { QuestionMediaPolicy } from '../../../domain/types/quiz/services/question-media-policy.js';
@Injectable()
export class DrizzleQuestionMediaPublication implements MediaPublication {
  readonly kind = QuestionMediaTarget.QUESTION;
  constructor(
    private readonly access: DrizzleWorkspacePublicationAccess,
    private readonly policy: QuestionMediaPolicy,
  ) {}
  get profile() {
    return this.policy.profile;
  }
  async lock(
    transaction: DatabaseTransaction,
    questionId: string,
    userId: string,
    expectedOrganization?: string,
  ): Promise<LockedMediaPublication> {
    const initial = await this.read(transaction, questionId);
    if (!initial) throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
    const access = await this.access.lockProject(transaction, initial.game.projectId, userId, expectedOrganization);
    const organizationId = access.organizationId;
    if (!organizationId) throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
    await transaction.select({ id: games.id }).from(games).where(eq(games.id, initial.game.id)).for('update');
    await transaction.select({ id: questions.id }).from(questions).where(eq(questions.id, questionId)).for('update');
    const current = await this.read(transaction, questionId);
    this.policy.assertAccess(
      access.allowed,
      initial.game.projectId,
      current
        ? {
            projectId: current.game.projectId,
            deletionDates: [current.question.deletedAt, current.quiz.deletedAt, current.game.deletedAt],
          }
        : null,
    );
    if (!current) throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
    return {
      organizationId,
      profile: this.policy.profile,
      reserve: async (submissionId) => {
        await transaction
          .update(questions)
          .set({ mediaProcessingSubmissionId: submissionId })
          .where(eq(questions.id, questionId));
        return current.question.mediaProcessingSubmissionId;
      },
      assertCurrent: (submissionId) =>
        this.policy.assertCurrent(current.question.mediaProcessingSubmissionId, submissionId),
      publish: async (submissionId, assetId) => {
        this.policy.assertCurrent(current.question.mediaProcessingSubmissionId, submissionId);
        await transaction
          .update(questions)
          .set({ mediaAssetId: assetId, mediaProcessingSubmissionId: null })
          .where(eq(questions.id, questionId));
        return current.question.mediaAssetId ? [current.question.mediaAssetId] : [];
      },
    };
  }
  private async read(transaction: DatabaseTransaction, questionId: string) {
    const [row] = await transaction
      .select({ question: questions, quiz: quizzes, game: games })
      .from(questions)
      .innerJoin(quizzes, eq(questions.quizId, quizzes.id))
      .innerJoin(games, eq(quizzes.gameId, games.id))
      .where(eq(questions.id, questionId));
    return row;
  }
}
