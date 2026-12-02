import { Inject, Injectable } from '@nestjs/common';
import { PartyCommandNotAvailableError, PartyNotFoundError } from '../../../domain/errors/index.js';
import { BroadcastPartyObservationUseCase } from '../../shared/use-cases/broadcast-party-observation-use-case.js';
import { GameTypePartyActionPolicyRegistryPort } from '../../types/shared/ports/game-type-party-action-policy-registry.port.js';
import type { SubmitPartyActionDto } from '../dto/submit-party-action.dto.js';
import { PlayerPartyActionRuntimePort } from '../ports/player-party-action-runtime.port.js';

@Injectable()
export class SubmitPartyActionUseCase {
  constructor(
    @Inject(PlayerPartyActionRuntimePort)
    private readonly playerPartyActionRuntime: PlayerPartyActionRuntimePort,
    @Inject(GameTypePartyActionPolicyRegistryPort)
    private readonly gameTypePartyActionPolicyRegistry: GameTypePartyActionPolicyRegistryPort,
    private readonly broadcastPartyObservationUseCase: BroadcastPartyObservationUseCase,
  ) {}

  async execute(input: SubmitPartyActionDto): Promise<void> {
    const target = await this.playerPartyActionRuntime.findSubmissionTarget({
      partyId: input.partyId,
      playerIdentity: input.playerIdentity,
    });

    if (!target) {
      throw new PartyNotFoundError({
        partyId: input.partyId,
        playerIdentity: input.playerIdentity,
      });
    }

    if (
      !target.settings.allowOptionChangeAfterVoting &&
      target.context?.lifecycle.stageId !== null &&
      target.context?.lifecycle.stageId !== undefined &&
      target.playerActionState?.stageId === target.context.lifecycle.stageId
    ) {
      throw new PartyCommandNotAvailableError({
        actionId: input.actionId,
        allowOptionChangeAfterVoting: target.settings.allowOptionChangeAfterVoting,
        currentStageId: target.context?.lifecycle.stageId,
        partyId: target.partyId,
        playerActionStageId: target.playerActionState?.stageId,
        playerIdentity: target.playerIdentity,
      });
    }

    const policy = this.gameTypePartyActionPolicyRegistry.resolveByGameType(target.gameType);
    const resolution = await policy.evaluateSubmission({
      actionId: input.actionId,
      context: target.context,
      gameId: target.gameId,
      partyId: target.partyId,
      playerIdentity: target.playerIdentity,
      status: target.status,
    });

    await this.playerPartyActionRuntime.saveSubmissionResult({
      actionId: input.actionId,
      context: resolution.context,
      partyId: target.partyId,
      playerIdentity: target.playerIdentity,
      scoreDelta: resolution.scoreDelta,
      status: resolution.status,
    });
    await this.broadcastPartyObservationUseCase.execute({ partyId: target.partyId });
  }
}
