import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { users } from '@pleey/backend-database/schema';
import type { GuestId } from '@pleey/domain/identity';
import { and, eq, isNull } from 'drizzle-orm';
import { Guest } from '../../domain/entities/guest.js';
import type { GuestRepository } from '../../domain/ports/guest.repository.js';

@Injectable()
export class DrizzleGuestRepository implements GuestRepository {
  constructor(@InjectDrizzle() private readonly database: Database) {}

  async findById(id: GuestId): Promise<Guest | null> {
    const [user] = await this.database
      .select()
      .from(users)
      .where(and(eq(users.id, id), eq(users.isAnonymous, true), isNull(users.deletedAt)))
      .limit(1);
    return user ? Guest.create({ id, username: user.username, avatarSeed: user.id, createdAt: user.createdAt }) : null;
  }
}
