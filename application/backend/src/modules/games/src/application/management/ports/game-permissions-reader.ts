import type { GameId } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import type { GamePermissions } from '../../../domain/management/value-objects/game-permissions.js';

export const GamePermissionsReaderProvider = Symbol('GamePermissionsReader');
export interface GamePermissionsReader {
  resolveGamePermissions(input: {
    readonly items: readonly { readonly gameId: GameId; readonly stageCount: number }[];
    readonly hostUserId: UserId;
  }): Promise<ReadonlyMap<GameId, GamePermissions>>;
}
