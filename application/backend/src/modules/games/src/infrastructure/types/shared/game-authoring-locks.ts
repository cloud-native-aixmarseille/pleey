import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { games, organizations, projects } from '@pleey/backend-database/schema';
import type { DrizzleWorkspacePublicationAccess } from '@pleey/backend-workspaces/persistence';
import type { UserId } from '@pleey/domain/identity';
import { and, eq, isNull } from 'drizzle-orm';
import { GameNotFoundError } from '../../../domain/errors/game-not-found.error.js';

async function lockProjectForAuthoring(transaction: DatabaseTransaction, projectId: string): Promise<void> {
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
  return lockAuthoredGame(transaction, gameId, lockProjectForAuthoring);
}

export async function lockGameForEditing(
  transaction: DatabaseTransaction,
  gameId: string,
  userId: UserId,
  access: DrizzleWorkspacePublicationAccess,
): Promise<void> {
  await lockAuthoredGame(transaction, gameId, (tx, projectId) => access.requireProjectAccess(tx, projectId, userId));
}

async function lockAuthoredGame(
  transaction: DatabaseTransaction,
  gameId: string,
  lockProject: (tx: DatabaseTransaction, projectId: string) => Promise<void>,
) {
  const [scope] = await transaction.select({ projectId: games.projectId }).from(games).where(eq(games.id, gameId));
  if (!scope) throw new GameNotFoundError({ operation: 'game-authoring-locks' });
  await lockProject(transaction, scope.projectId);
  const [game] = await transaction
    .select()
    .from(games)
    .where(and(eq(games.id, gameId), eq(games.projectId, scope.projectId), isNull(games.deletedAt)))
    .for('update');
  // A move between the initial read and the lock invalidates this scope.
  if (!game) throw new GameNotFoundError({ operation: 'game-authoring-locks' });
  return game;
}
