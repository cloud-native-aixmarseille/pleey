import {
  DatabaseMediaAssetStatus,
  DatabasePartyStatus,
  media,
  mediaAssets,
  parties,
  questions,
  quizzes,
  themeAssets,
  users,
} from '@pleey/backend-database/schema';
import { QuestionMediaPolicy } from '@pleey/backend-games/domain';
import { CleanupMediaAssetsUseCase } from '@pleey/backend-media/application';
import { MediaOutputPolicy } from '@pleey/backend-media/contracts';
import { DrizzleMediaAccessIssuer, DrizzleMediaAssetMaintenance } from '@pleey/backend-media/infrastructure';
import { ThemeMediaPolicy } from '@pleey/backend-themes/domain';
import { MediaPublicationFixture } from '@pleey/backend-worker/testing';
import { MediaDeliveryUrls } from '@pleey/domain/media';
import { eq } from 'drizzle-orm';
import { vi } from 'vitest';
import { MigrateStoredMediaUseCase } from '../application/media/use-cases/migrate-stored-media-use-case.js';
import { LegacyMediaPurpose } from '../domain/legacy-media-purpose.js';
import { MediaUpgradePolicy } from '../domain/media-upgrade-policy.js';
import { legacyQuestions, legacyThemeAssets } from '../infrastructure/database/legacy-schema.js';
import { DrizzleMediaStorageMigration } from '../infrastructure/media/drizzle-media-storage-migration.js';
import { HistoricalDatabaseFixture, HistoricalSchema } from './historical-database.fixture.js';

export class MediaStorageMigrationFixture {
  readonly migrations: DrizzleMediaStorageMigration;
  readonly cleanup: CleanupMediaAssetsUseCase;
  readonly issuer: DrizzleMediaAccessIssuer;
  readonly processor = {
    process: vi.fn().mockResolvedValue({
      content: Buffer.from('converted'),
      mimeType: 'image/webp',
      extension: 'webp',
      width: 10,
      height: 10,
      durationSeconds: null,
    }),
  };
  readonly migrate: MigrateStoredMediaUseCase;
  private constructor(readonly processing: MediaPublicationFixture) {
    this.migrations = new DrizzleMediaStorageMigration(
      processing.database,
      processing.staging,
      new MediaOutputPolicy(),
      new MediaDeliveryUrls(),
      new MediaUpgradePolicy(new QuestionMediaPolicy(), new ThemeMediaPolicy()),
    );
    this.migrate = new MigrateStoredMediaUseCase(
      this.migrations,
      processing.inputs,
      this.processor,
      new MediaOutputPolicy(),
    );
    this.cleanup = new CleanupMediaAssetsUseCase(
      new DrizzleMediaAssetMaintenance(processing.database, processing.staging, processing.references),
    );
    this.issuer = new DrizzleMediaAccessIssuer(processing.database, 300, new MediaDeliveryUrls());
  }
  static async open(url?: string) {
    return new MediaStorageMigrationFixture(
      await MediaPublicationFixture.open(url, new HistoricalDatabaseFixture(HistoricalSchema.BEFORE_MEDIA_CUTOVER)),
    );
  }
  async seed(purpose = LegacyMediaPurpose.QUESTION, avatar = false) {
    const { database, questionId, organizationId, userId } = this.processing;
    const [original] = await database
      .insert(media)
      .values({ mimeType: 'image/png', content: Buffer.from('retained original') })
      .returning();
    let targetId = original.id;
    if (purpose === LegacyMediaPurpose.QUESTION)
      await database.update(legacyQuestions).set({ mediaId: original.id }).where(eq(questions.id, questionId));
    else {
      const [asset] = await database.insert(themeAssets).values({ organizationId, width: 10, height: 10 }).returning();
      targetId = asset.id;
      await database.update(legacyThemeAssets).set({ mediaId: original.id }).where(eq(legacyThemeAssets.id, asset.id));
    }
    if (avatar) await database.update(users).set({ avatarMediaId: original.id }).where(eq(users.id, userId));
    return { original, targetId };
  }
  async played(legacyId: string) {
    const { database, questionId, userId } = this.processing;
    const [question] = await database
      .select({ gameId: quizzes.gameId })
      .from(questions)
      .innerJoin(quizzes, eq(questions.quizId, quizzes.id))
      .where(eq(questions.id, questionId));
    const [party] = await database
      .insert(parties)
      .values({
        gameId: question.gameId,
        hostId: userId,
        pin: '123456',
        status: DatabasePartyStatus.ENDED,
        phase: 'ended',
        endedAt: new Date(),
        settings: {},
        themeDocument: {},
        playedContent: { stages: [{ label: 'Retained stage', points: 1000, media: { legacyId } }] },
      })
      .returning();
    return party;
  }
  async orphan() {
    const output = await this.processing.output();
    const [asset] = await this.processing.database.transaction(async (transaction) => {
      await this.processing.staging.retain(transaction, output);
      return transaction
        .insert(mediaAssets)
        .values({
          objectKey: output.reference.value,
          uri: '/private',
          mimeType: output.contentType,
          byteSize: output.size,
          status: DatabaseMediaAssetStatus.READY,
        })
        .returning();
    });
    return { asset, output };
  }
  close() {
    return this.processing.close();
  }
}
