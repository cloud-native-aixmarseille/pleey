import type { Database } from '@pleey/backend-database/runtime';
import { games, media, organizations, projects, questions, quizzes, users } from '@pleey/backend-database/schema';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { eq } from 'drizzle-orm';
import { DrizzleMediaAccessIssuer } from '../../../infrastructure/drizzle-media-access-issuer.js';
import { DrizzleMediaAssetLifecycle } from '../../../infrastructure/drizzle-media-asset-lifecycle.js';
import { DrizzleMediaAssetPublisher } from '../../../infrastructure/drizzle-media-asset-publisher.js';
import { LegacyQuestionMediaMigrator } from '../../../infrastructure/legacy-question-media-migrator.js';
import { MediaAssetCleanupHandler } from '../../../infrastructure/media-asset-cleanup-handler.js';
import { MediaLifecycleFixture } from '../unit/media-lifecycle.fixture.js';

export class MediaPersistenceFixture extends MediaLifecycleFixture {
  readonly nativePublisher: DrizzleMediaAssetPublisher;
  readonly lifecycle = new DrizzleMediaAssetLifecycle();
  readonly cleanup: MediaAssetCleanupHandler;
  readonly issuer: DrizzleMediaAccessIssuer;
  readonly migrator: LegacyQuestionMediaMigrator;

  private constructor(
    private readonly native: NativeDatabaseFixture,
    readonly database: Database,
  ) {
    super();
    this.nativePublisher = new DrizzleMediaAssetPublisher(database, this.processor, this.storage);
    this.cleanup = new MediaAssetCleanupHandler(database, this.storage);
    this.issuer = new DrizzleMediaAccessIssuer(database, this.storage);
    this.migrator = new LegacyQuestionMediaMigrator(database, this.nativePublisher, this.lifecycle);
  }

  static async open(serverUrl?: string): Promise<MediaPersistenceFixture> {
    const native = new NativeDatabaseFixture();
    return new MediaPersistenceFixture(native, await native.open(serverUrl));
  }

  async seedContent(assetId?: string) {
    const [organization] = await this.database.insert(organizations).values({ name: 'Media group' }).returning();
    const [project] = await this.database
      .insert(projects)
      .values({ name: 'Media project', organizationId: organization.id })
      .returning();
    const [game] = await this.database
      .insert(games)
      .values({ title: 'Media game', type: 'quiz', projectId: project.id })
      .returning();
    const [quiz] = await this.database.insert(quizzes).values({ gameId: game.id }).returning();
    const [question] = await this.database
      .insert(questions)
      .values({ quizId: quiz.id, questionText: 'Question', type: 'multiple', position: 0, mediaAssetId: assetId })
      .returning();
    return { organization, project, game, quiz, question };
  }

  async seedLegacy(sharedWithAvatar: boolean) {
    const content = await this.seedContent();
    const [original] = await this.database
      .insert(media)
      .values({ mimeType: 'image/png', content: Buffer.from('retained-original') })
      .returning();
    await this.database
      .update(questions)
      .set({ legacyQuestionMediaId: original.id })
      .where(eq(questions.id, content.question.id));
    if (sharedWithAvatar)
      await this.database
        .insert(users)
        .values({ username: `Host ${original.id}`, email: `${original.id}@example.test`, avatarMediaId: original.id });
    return { ...content, original };
  }

  close(): Promise<void> {
    return this.native.close();
  }
}
