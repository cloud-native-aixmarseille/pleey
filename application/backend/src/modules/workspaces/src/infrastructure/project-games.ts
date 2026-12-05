import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
export abstract class ProjectGames {
  abstract count(transaction: DatabaseTransaction, projectId: string): Promise<number>;
  abstract relocate(transaction: DatabaseTransaction, sourceId: string, targetId: string): Promise<void>;
}
