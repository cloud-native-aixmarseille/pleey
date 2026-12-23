import { Inject, Injectable } from '@nestjs/common';
import type { GamePermissions } from '@pleey/backend-games/contracts';
import type { GameId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import { GamePermissionPolicy } from '../../../domain/management/services/game-permission-policy.js';
import type { ActivePartyGameConflict } from '../../shared/ports/party-management.port.js';
import { PartyManagementPort } from '../../shared/ports/party-management.port.js';
import { PartyStageConfigurationPort } from '../../types/shared/ports/party-stage-configuration.port.js';

@Injectable()
export class GamePermissionResolver {
  constructor(
    private readonly partyManagement: PartyManagementPort,
    private readonly partyStageConfiguration: PartyStageConfigurationPort,
    @Inject(GamePermissionPolicy) private readonly policy: GamePermissionPolicy,
  ) {}

  async resolveGamePermissions({
    items,
    hostUserId,
  }: {
    items: readonly {
      gameId: GameId;
      stageCount: number;
    }[];
    hostUserId: UserId;
  }): Promise<Map<GameId, GamePermissions>> {
    const activeHostConflicts = await this.partyManagement.findActivePartiesByHostId(hostUserId);
    const activePartyByGameId = new Map<GameId, ActivePartyGameConflict | null>(
      await Promise.all(
        items.map(
          async (item) => [item.gameId, await this.partyManagement.findActivePartyByGameId(item.gameId)] as const,
        ),
      ),
    );

    return new Map(
      items.map(
        (item) =>
          [
            item.gameId,
            this.policy.resolve({
              hasActiveParty: (activePartyByGameId.get(item.gameId) ?? null) !== null,
              hasHostConflictForAnotherGame: activeHostConflicts.some((party) => party.gameId !== item.gameId),
              stageCount: item.stageCount,
            }),
          ] as const,
      ),
    );
  }

  async assertCanCreateParty({ gameId, hostUserId }: { gameId: GameId; hostUserId: UserId }): Promise<void> {
    const [gameConflict, hostConflicts, stageCount] = await Promise.all([
      this.partyManagement.findActivePartyByGameId(gameId),
      this.partyManagement.findActivePartiesByHostId(hostUserId),
      this.partyStageConfiguration.getStageCount(gameId),
    ]);
    this.policy.assertCanCreate({ gameId, hostUserId, gameConflict, hostConflicts, stageCount });
  }
}
