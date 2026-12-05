import { DatabaseMediaAssetStatus, mediaAssets, organizations, themeAssets } from '@pleey/backend-database/schema';
import { describe, expect, it } from 'vitest';
import { ThemeErrorCode } from '../domain/errors/theme-error.js';
import { ThemeFixtureFactory } from '../test-utils/fixtures/theme-fixture-factory.js';
import { ThemePersistenceFixture } from '../test-utils/fixtures/theme-persistence.fixture.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe('DrizzleThemeRepository', () => {
  describe.each([
    { provider: 'PGlite', url: undefined, enabled: true },
    { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
  ])('$provider themes', ({ url, enabled }) => {
    it.skipIf(!enabled)(
      'protects revision updates and scopes filtered pages and ready assets',
      async () => {
        // Arrange
        const fixture = await ThemePersistenceFixture.open(url);
        try {
          const [organization, unrelated] = await fixture.database
            .insert(organizations)
            .values([{ name: 'Community' }, { name: 'Unrelated' }])
            .returning();
          const organizationId = fixture.organizationIdentifier.parse(organization.id);
          const unrelatedId = fixture.organizationIdentifier.parse(unrelated.id);
          const document = new ThemeFixtureFactory().createDocument();
          const theme = await fixture.repository.save(organizationId, document);
          await fixture.repository.save(organizationId, { ...document, name: 'Workshop' });
          await fixture.repository.save(unrelatedId, document);
          // Act
          const updates = await Promise.allSettled([
            fixture.repository.save(organizationId, { ...document, name: 'Meetup first' }, theme.id, 1),
            fixture.repository.save(organizationId, { ...document, name: 'Meetup second' }, theme.id, 1),
          ]);
          // Assert
          expect(updates.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
          expect(updates.find((outcome) => outcome.status === 'rejected')).toMatchObject({
            reason: { code: ThemeErrorCode.REVISION_CONFLICT },
          });
          expect(
            await fixture.repository.findPage(organizationId, { page: 1, pageSize: 10, search: '  meetup  ' }),
          ).toMatchObject({ totalCount: 1, overallCount: 2, items: [{ id: theme.id, revision: 2 }] });
          expect(await fixture.repository.findById(unrelatedId, theme.id)).toBeNull();
          const [file] = await fixture.database
            .insert(mediaAssets)
            .values({
              objectKey: 'ready/theme',
              uri: '/private',
              mimeType: 'image/webp',
              byteSize: 10,
              status: DatabaseMediaAssetStatus.READY,
            })
            .returning();
          const [asset] = await fixture.database
            .insert(themeAssets)
            .values({ organizationId, mediaAssetId: file.id, width: 10, height: 10 })
            .returning();
          expect(await fixture.repository.assetBelongsToOrganization(organizationId, asset.id)).toBe(true);
          expect(await fixture.repository.assetBelongsToOrganization(unrelatedId, asset.id)).toBe(false);
        } finally {
          await fixture.close();
        }
      },
      30_000,
    );
  });
});
