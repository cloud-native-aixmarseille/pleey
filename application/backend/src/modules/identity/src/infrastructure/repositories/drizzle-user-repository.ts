import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { authSessions, media, users } from '@pleey/backend-database/schema';
import { Media } from '@pleey/backend-media/contracts';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { MediaId } from '@pleey/domain/media';
import { and, eq, isNull, type SQL, sql } from 'drizzle-orm';
import { User, type UserId } from '../../domain/entities/user.js';
import type { UserRepository } from '../../domain/ports/user.repository.js';
import type { IdentityAuthority } from '../../domain/types/identity-transfer.js';

@Injectable()
export class DrizzleUserRepository implements UserRepository {
  constructor(@InjectDrizzle() private readonly database: Database) {}

  findById(id: UserId): Promise<User | null> {
    return this.find(eq(users.id, id));
  }
  findByEmail(email: string): Promise<User | null> {
    return this.find(eq(users.email, email));
  }
  findByUsername(username: string): Promise<User | null> {
    return this.find(eq(users.username, username));
  }

  async updateAvatar(authority: IdentityAuthority, avatar: Media): Promise<User> {
    return this.database.transaction(async (transaction) => {
      const [user] = await transaction
        .select()
        .from(users)
        .where(and(eq(users.id, authority.userId), eq(users.isAnonymous, false), isNull(users.deletedAt)))
        .for('update');
      if (!user || user.banned) throw new OperationalError('UNAUTHORIZED');
      const [session] = await transaction
        .select({ id: authSessions.id })
        .from(authSessions)
        .where(
          and(
            eq(authSessions.userId, authority.userId),
            eq(authSessions.id, authority.sessionId),
            sql`${authSessions.expiresAt} > clock_timestamp()`,
          ),
        );
      if (!session) throw new OperationalError('SESSION_REVOKED');
      const [replacement] = await transaction
        .insert(media)
        .values({ mimeType: avatar.mimeType, content: Buffer.from(avatar.content) })
        .returning();
      await transaction.update(users).set({ avatarMediaId: replacement.id }).where(eq(users.id, user.id));
      if (user.avatarMediaId)
        await transaction
          .delete(media)
          .where(
            and(
              eq(media.id, user.avatarMediaId),
              sql`NOT EXISTS (SELECT 1 FROM users WHERE avatar_media_id = ${user.avatarMediaId})`,
              sql`NOT EXISTS (SELECT 1 FROM questions WHERE question_media_id = ${user.avatarMediaId})`,
            ),
          );
      return this.toDomain(user, replacement);
    });
  }

  private async find(predicate: SQL): Promise<User | null> {
    const [row] = await this.database
      .select({ user: users, avatar: media })
      .from(users)
      .leftJoin(media, and(eq(users.avatarMediaId, media.id), isNull(media.deletedAt)))
      .where(and(predicate, eq(users.isAnonymous, false), isNull(users.deletedAt)))
      .limit(1);
    return row ? this.toDomain(row.user, row.avatar) : null;
  }

  private toDomain(user: typeof users.$inferSelect, avatar: typeof media.$inferSelect | null): User {
    return new User(
      user.id as UserId,
      user.username,
      user.email,
      avatar
        ? new Media(
            avatar.id as MediaId,
            avatar.mimeType,
            Buffer.from(avatar.content),
            avatar.createdAt,
            avatar.updatedAt,
          )
        : null,
      user.createdAt,
    );
  }
}
