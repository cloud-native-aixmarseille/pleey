import type { GamePermissions } from '@pleey/backend-games/contracts';
import { CreatePartyDisabledReason, LaunchReadinessDisabledReason } from '@pleey/backend-games/contracts';
import type { ActionPermission } from '@pleey/domain/permissions';
import {
  ActivePartyExistsError,
  GameAlreadyHasActivePartyError,
  GameNotFoundError,
  HostAlreadyHasActivePartyForGameError,
  PartyCommandNotAvailableError,
  PartyStagesNotAvailableError,
} from '../../errors/index.js';

export class GamePermissionPolicy {
  assertHost(anonymous: boolean): void {
    if (anonymous) throw new PartyCommandNotAvailableError({ reason: 'registeredHostRequired' });
  }

  assertMembership(gameId: string, isMember: boolean): void {
    if (!isMember) throw new GameNotFoundError({ gameId });
  }

  assertCanCreate(input: {
    gameId: string;
    hostUserId: string;
    stageCount: number;
    gameConflict: { partyId: string; hostUserId: string } | null;
    hostConflicts: readonly { partyId: string; gameId: string }[];
  }): void {
    const permission = this.resolve({
      hasActiveParty: input.gameConflict !== null,
      hasHostConflictForAnotherGame: input.hostConflicts.some((party) => party.gameId !== input.gameId),
      stageCount: input.stageCount,
    }).createParty;
    if (permission.allowed) return;
    const context = { gameId: input.gameId, hostUserId: input.hostUserId };
    if (permission.reason === CreatePartyDisabledReason.NO_STAGES_AVAILABLE)
      throw new PartyStagesNotAvailableError({ ...context, stageCount: input.stageCount });
    if (permission.reason === CreatePartyDisabledReason.ACTIVE_PARTY_EXISTS) {
      const Conflict =
        input.gameConflict?.hostUserId === input.hostUserId
          ? HostAlreadyHasActivePartyForGameError
          : GameAlreadyHasActivePartyError;
      throw new Conflict({ ...context, activePartyId: input.gameConflict?.partyId });
    }
    throw new ActivePartyExistsError({
      ...context,
      conflictingPartyIds: input.hostConflicts.map((party) => party.partyId),
    });
  }

  resolve({
    hasActiveParty,
    hasHostConflictForAnotherGame,
    stageCount,
  }: {
    hasActiveParty: boolean;
    hasHostConflictForAnotherGame: boolean;
    stageCount: number;
  }): GamePermissions {
    const launchReadiness = this.resolveLaunchReadinessPermission({ stageCount });

    return {
      createParty: this.resolveCreatePartyPermission({
        hasActiveParty,
        hasHostConflictForAnotherGame,
        launchReadiness,
      }),
      launchReadiness,
    };
  }

  private resolveLaunchReadinessPermission({
    stageCount,
  }: {
    stageCount: number;
  }): ActionPermission<LaunchReadinessDisabledReason> {
    if (!(stageCount > 0)) {
      return {
        allowed: false,
        reason: LaunchReadinessDisabledReason.NO_STAGES_AVAILABLE,
      };
    }

    return {
      allowed: true,
      reason: null,
    };
  }

  private resolveCreatePartyPermission({
    hasActiveParty,
    hasHostConflictForAnotherGame,
    launchReadiness,
  }: {
    hasActiveParty: boolean;
    hasHostConflictForAnotherGame: boolean;
    launchReadiness: ActionPermission<LaunchReadinessDisabledReason>;
  }): ActionPermission<CreatePartyDisabledReason> {
    if (!launchReadiness.allowed) {
      return {
        allowed: false,
        reason: CreatePartyDisabledReason.NO_STAGES_AVAILABLE,
      };
    }

    if (hasActiveParty) {
      return {
        allowed: false,
        reason: CreatePartyDisabledReason.ACTIVE_PARTY_EXISTS,
      };
    }

    if (hasHostConflictForAnotherGame) {
      return {
        allowed: false,
        reason: CreatePartyDisabledReason.HOST_HAS_ACTIVE_PARTY,
      };
    }

    return {
      allowed: true,
      reason: null,
    };
  }
}
