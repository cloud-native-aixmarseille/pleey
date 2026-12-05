import {
  DatabasePartyStatus,
  games,
  media,
  mediaAssets,
  organizations,
  parties,
  partyMediaAssets,
  projects,
  questions,
  quizzes,
  users,
} from '@pleey/backend-database/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { MediaPersistenceFixture } from '../test-utils/fixtures/integration/media-persistence.fixture.js';
import { MEDIA_PENDING_LIFETIME_MS } from './media-lifecycle.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider media persistence', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'commits verified metadata before upload and prevents compensation from deleting an attached asset',
    async () => {
      // Arrange
      const fixture = await MediaPersistenceFixture.open(url);
      try {
        fixture.storage.put.mockImplementation(async (key) => {
          const [record] = await fixture.database.select().from(mediaAssets).where(eq(mediaAssets.objectKey, key));
          expect(record).toMatchObject({
            status: 'pending',
            byteSize: fixture.processed.content.length,
            mimeType: 'image/webp',
          });
        });
        const started = Date.now();
        // Act
        const asset = await fixture.nativePublisher.publish(fixture.media);
        const [record] = await fixture.database.select().from(mediaAssets).where(eq(mediaAssets.id, asset.id));
        await fixture.database.transaction((transaction) => fixture.lifecycle.attach(transaction, asset));
        await fixture.nativePublisher.discard(asset);
        // Assert
        expect(record.deleteAfter?.getTime()).toBeGreaterThanOrEqual(started + MEDIA_PENDING_LIFETIME_MS);
        expect(fixture.storage.delete).not.toHaveBeenCalled();
        const outage = vi.spyOn(fixture.database, 'insert').mockImplementation(() => {
          throw new Error('DATABASE_UNAVAILABLE');
        });
        fixture.storage.put.mockClear();
        await expect(fixture.nativePublisher.publish(fixture.media)).rejects.toThrow('DATABASE_UNAVAILABLE');
        expect(fixture.storage.put).not.toHaveBeenCalled();
        outage.mockRestore();
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'retains uncertain uploads until expiry and retries failed object deletion before removing its ledger',
    async () => {
      // Arrange
      const fixture = await MediaPersistenceFixture.open(url);
      try {
        fixture.storage.put.mockRejectedValue(new Error('UPLOAD_UNCERTAIN'));
        fixture.storage.delete.mockRejectedValue(new Error('STORAGE_UNAVAILABLE'));
        const started = Date.now();
        // Act
        await expect(fixture.nativePublisher.publish(fixture.media)).rejects.toThrow('UPLOAD_UNCERTAIN');
        const [record] = await fixture.database.select().from(mediaAssets);
        expect(record.status).toBe('retired');
        expect(record.deleteAfter?.getTime()).toBeGreaterThanOrEqual(started + MEDIA_PENDING_LIFETIME_MS);
        await fixture.database.update(mediaAssets).set({ deleteAfter: new Date(0) });
        await fixture.cleanup.sweep();
        expect(await fixture.database.select({ status: mediaAssets.status }).from(mediaAssets)).toEqual([
          { status: 'deleting' },
        ]);
        await fixture.database.update(mediaAssets).set({ deleteAfter: new Date(0) });
        fixture.storage.delete.mockImplementation(async () => {
          expect(await fixture.database.select({ status: mediaAssets.status }).from(mediaAssets)).toEqual([
            { status: 'deleting' },
          ]);
        });
        await fixture.cleanup.sweep();
        // Assert
        expect(await fixture.database.select().from(mediaAssets)).toEqual([]);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'restricts grants to ready referenced content and retires orphaned assets',
    async () => {
      // Arrange
      const fixture = await MediaPersistenceFixture.open(url);
      try {
        const asset = await fixture.nativePublisher.publish(fixture.media);
        const content = await fixture.seedContent(asset.id);
        const playedAsset = await fixture.nativePublisher.publish(fixture.media);
        const playedContent = await fixture.seedContent(playedAsset.id);
        await fixture.database.transaction((transaction) => fixture.lifecycle.attach(transaction, playedAsset));
        const [host] = await fixture.database
          .insert(users)
          .values({ username: 'Host', email: 'host@example.test' })
          .returning();
        const [completedParty] = await fixture.database
          .insert(parties)
          .values({
            gameId: playedContent.game.id,
            hostId: host.id,
            pin: '123456',
            status: DatabasePartyStatus.ENDED,
            phase: 'ended',
            endedAt: new Date(),
            settings: {},
            themeDocument: {},
          })
          .returning();
        await fixture.database
          .insert(partyMediaAssets)
          .values({ partyId: completedParty.id, mediaAssetId: playedAsset.id });
        await fixture.database.delete(questions).where(eq(questions.id, playedContent.question.id));
        await fixture.database.transaction((transaction) => fixture.lifecycle.retire(transaction, playedAsset.id));
        fixture.storage.signReadUrl.mockResolvedValue({
          uri: 'https://storage.example.test/private?signature=test',
          expiresAt: '2026-12-03T00:05:00Z',
        });
        // Act + Assert: a live reference is insufficient before the upload is attached.
        await expect(fixture.issuer.issue(asset.id)).rejects.toThrow('MEDIA_UNAVAILABLE');
        await fixture.database.transaction((transaction) => fixture.lifecycle.attach(transaction, asset));
        expect(await fixture.issuer.issue(asset.id)).toMatchObject({ id: asset.id, mimeType: 'image/webp' });
        for (const [table, id] of [
          [questions, content.question.id],
          [quizzes, content.quiz.id],
          [games, content.game.id],
          [projects, content.project.id],
          [organizations, content.organization.id],
        ] as const) {
          await fixture.database.update(table).set({ deletedAt: new Date() }).where(eq(table.id, id));
          await expect(fixture.issuer.issue(asset.id)).rejects.toThrow('MEDIA_UNAVAILABLE');
          await fixture.database.update(table).set({ deletedAt: null }).where(eq(table.id, id));
        }
        await fixture.database.delete(questions).where(eq(questions.id, content.question.id));
        await expect(fixture.issuer.issue(asset.id)).rejects.toThrow('MEDIA_UNAVAILABLE');
        await fixture.cleanup.sweep();
        expect(
          await fixture.database
            .select({ status: mediaAssets.status })
            .from(mediaAssets)
            .where(eq(mediaAssets.id, asset.id)),
        ).toEqual([{ status: 'retired' }]);
        expect(fixture.storage.delete).not.toHaveBeenCalled();
        await fixture.database
          .update(mediaAssets)
          .set({ deleteAfter: new Date(0) })
          .where(eq(mediaAssets.id, asset.id));
        await fixture.cleanup.sweep();
        expect(await fixture.database.select().from(mediaAssets)).toMatchObject([
          { id: playedAsset.id, status: 'ready' },
        ]);
        expect(fixture.storage.delete).toHaveBeenCalledTimes(1);
        expect(fixture.storage.delete).not.toHaveBeenCalledWith(expect.stringContaining(playedAsset.id));
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'preserves recoverable originals on conversion failure and serializes concurrent legacy conversions',
    async () => {
      // Arrange: one original is also a user avatar and must outlive the question conversion.
      const fixture = await MediaPersistenceFixture.open(url);
      try {
        const shared = await fixture.seedLegacy(true);
        const exclusive = await fixture.seedLegacy(false);
        fixture.processor.process.mockRejectedValueOnce(new Error('INVALID_LEGACY_MEDIA'));
        // Act + Assert: failed validation retains both references and original bytes.
        await expect(fixture.migrator.onModuleInit()).rejects.toThrow('INVALID_LEGACY_MEDIA');
        expect(await fixture.database.select().from(media)).toHaveLength(2);
        const outage = vi
          .spyOn(fixture.database, 'transaction')
          .mockRejectedValueOnce(new Error('REFERENCE_WRITE_FAILED'));
        await expect(fixture.migrator.onModuleInit()).rejects.toThrow('REFERENCE_WRITE_FAILED');
        outage.mockRestore();
        expect(await fixture.database.select({ legacy: questions.legacyQuestionMediaId }).from(questions)).toHaveLength(
          2,
        );
        await Promise.all([fixture.migrator.onModuleInit(), fixture.migrator.onModuleInit()]);
        const converted = await fixture.database.select().from(questions);
        expect(converted.every((question) => question.mediaAssetId && question.legacyQuestionMediaId === null)).toBe(
          true,
        );
        expect(await fixture.database.select({ id: media.id }).from(media)).toEqual([{ id: shared.original.id }]);
        expect(await fixture.database.select().from(media).where(eq(media.id, exclusive.original.id))).toEqual([]);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );
});
