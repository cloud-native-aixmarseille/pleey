import type { GamePermissions } from '@pleey/backend-games/contracts';
import { CreatePartyDisabledReason, LaunchReadinessDisabledReason } from '@pleey/backend-games/contracts';
import type { ActionPermission } from '@pleey/domain/permissions';

export class GamePermissionPolicy {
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
