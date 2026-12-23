import type { Database } from '@pleey/backend-database/runtime';
import { media, users } from '@pleey/backend-database/schema';
import type { UserFixtureParams } from '../unit/user.fixture.js';
import { createUserFixture } from '../unit/user.fixture.js';

/** Business identity fixture. Authentication tests create credentials through native Better Auth. */
export const createPersistedUserFixture = async (database: Database, params: UserFixtureParams = {}) => {
  const fixture = createUserFixture(params);
  return database.transaction(async (transaction) => {
    const [avatar] = fixture.avatar
      ? await transaction
          .insert(media)
          .values({ mimeType: fixture.avatar.mimeType, content: Buffer.from(fixture.avatar.content) })
          .returning({ id: media.id })
      : [];
    const [user] = await transaction
      .insert(users)
      .values({ username: fixture.username, email: fixture.email, avatarMediaId: avatar?.id })
      .returning();
    return user;
  });
};
