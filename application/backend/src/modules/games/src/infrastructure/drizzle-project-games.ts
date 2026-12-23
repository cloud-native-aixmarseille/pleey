import { Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { games } from '@pleey/backend-database/schema';
import { ProjectGames } from '@pleey/backend-workspaces/persistence';
import { and, count, eq, isNull } from 'drizzle-orm';
/** The workspace operation holds the source organization lock and validates the destination. */
@Injectable()
export class DrizzleProjectGames extends ProjectGames {
  async count(transaction: DatabaseTransaction, projectId: string): Promise<number> {
    const [result] = await transaction
      .select({ count: count() })
      .from(games)
      .where(and(eq(games.projectId, projectId), isNull(games.deletedAt)));
    return result.count;
  }
  async relocate(transaction: DatabaseTransaction, sourceId: string, targetId: string): Promise<void> {
    await transaction
      .update(games)
      .set({ projectId: targetId })
      .where(and(eq(games.projectId, sourceId), isNull(games.deletedAt)));
  }
}
