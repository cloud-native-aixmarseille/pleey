import { count, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { media, users } from './schema.js';
import { NativeDatabaseFixture } from './test-utils/native-database.fixture.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider application persistence', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'preserves application identifiers, binary values, nullable uniqueness and rollback',
    async () => {
      // Arrange: native migrations and the production Nest registration on a fresh database.
      const fixture = new NativeDatabaseFixture();
      const database = await fixture.open(url);
      try {
        // Act: insert binary media and two users sharing a null optional avatar.
        const [asset] = await database
          .insert(media)
          .values({ mimeType: 'image/png', content: Buffer.from([0, 255, 7]) })
          .returning();
        const accounts = await database
          .insert(users)
          .values([
            { username: 'alpha', email: 'alpha@example.test' },
            { username: 'beta', email: 'beta@example.test' },
          ])
          .returning();
        await expect(
          database.transaction(async (transaction) => {
            await transaction.update(users).set({ avatarMediaId: asset.id }).where(eq(users.id, accounts[0].id));
            await transaction.update(users).set({ avatarMediaId: asset.id }).where(eq(users.id, accounts[1].id));
          }),
        ).rejects.toThrow();

        // Assert: the failed unique assignment rolls back both writes, preserving data and UUID v7 identities.
        expect(await database.select({ avatar: users.avatarMediaId }).from(users)).toEqual([
          { avatar: null },
          { avatar: null },
        ]);
        expect(Buffer.from(asset.content)).toEqual(Buffer.from([0, 255, 7]));
        expect(accounts[0].id).toMatch(/^[a-f0-9-]{14}7[a-f0-9-]{21}$/);
        expect(accounts[0].createdAt).toBeInstanceOf(Date);
        expect(await database.select({ count: count() }).from(users)).toEqual([{ count: 2 }]);
      } finally {
        await fixture.close();
      }
      await expect(database.select().from(users)).rejects.toThrow();
    },
    30_000,
  );
});
