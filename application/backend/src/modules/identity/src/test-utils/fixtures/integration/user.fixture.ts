import { type PrismaService } from '@pleey/backend-database/runtime';
import type { UserFixtureParams } from '../unit/user.fixture.js';
import { createUserFixture } from '../unit/user.fixture.js';

type PersistedUserFixtureParams = UserFixtureParams;

function toPrismaBytes(content: Buffer): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(content.byteLength);
  bytes.set(content);
  return bytes as Uint8Array<ArrayBuffer>;
}

export const createPersistedUserFixture = async (prisma: PrismaService, params: PersistedUserFixtureParams = {}) => {
  const fixture = createUserFixture(params);

  return prisma.user.create({
    data: {
      username: fixture.username,
      authentication: { create: { email: fixture.email, password: 'hashed-password' } },
      ...(fixture.avatar
        ? {
            avatar: {
              create: {
                mimeType: fixture.avatar.mimeType,
                content: toPrismaBytes(fixture.avatar.content),
              },
            },
          }
        : {}),
    },
  });
};
