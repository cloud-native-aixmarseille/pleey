import { Buffer } from 'node:buffer';
import { type Prisma } from '@pleey/backend-database/client';
import { Media } from '@pleey/backend-media/contracts';
import { type MediaId } from '@pleey/domain/media';
import { User, type UserId } from '../../domain/entities/user.js';
import { UserNotFoundError } from '../../domain/errors/index.js';

export const USER_PROFILE_INCLUDE = {
  avatar: true,
  authentication: { select: { email: true } },
} satisfies Prisma.UserInclude;

export function toDomainUser(user: Prisma.UserGetPayload<{ include: typeof USER_PROFILE_INCLUDE }>): User {
  if (!user.authentication) {
    throw new UserNotFoundError({ userId: user.id, reason: 'missingAuthentication' });
  }
  const media = user.avatar;
  return new User(
    user.id as UserId,
    user.username,
    user.authentication.email,
    media
      ? new Media(media.id as MediaId, media.mimeType, Buffer.from(media.content), media.createdAt, media.updatedAt)
      : null,
    user.createdAt,
  );
}
