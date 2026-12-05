import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { games, organizations, projects } from '@pleey/backend-database/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { GameNotFoundError } from '../../../domain/errors/game-not-found.error.js';

export async function lockProjectForAuthoring(transaction: DatabaseTransaction, projectId: string): Promise<void> {
  const [scope] = await transaction
    .select({ organizationId: projects.organizationId })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!scope) throw new GameNotFoundError({ operation: 'game-authoring-locks' });
  const [organization] = await transaction
    .select({ id: organizations.id })
    .from(organizations)
    .where(and(eq(organizations.id, scope.organizationId), isNull(organizations.deletedAt)))
    .for('update');
  const [project] = await transaction
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));
  if (!organization || !project) throw new GameNotFoundError({ operation: 'game-authoring-locks' });
}

export async function lockGameForAuthoring(
  transaction: DatabaseTransaction,
  gameId: string,
): Promise<typeof games.$inferSelect> {
  const [scope] = await transaction.select({ projectId: games.projectId }).from(games).where(eq(games.id, gameId));
  if (!scope) throw new GameNotFoundError({ operation: 'game-authoring-locks' });
  await lockProjectForAuthoring(transaction, scope.projectId);
  const [game] = await transaction
    .select()
    .from(games)
    .where(and(eq(games.id, gameId), isNull(games.deletedAt)))
    .for('update');
  // Relocation within the locked organization may have completed before the lock was acquired.
  if (!game) throw new GameNotFoundError({ operation: 'game-authoring-locks' });
  return game;
}
