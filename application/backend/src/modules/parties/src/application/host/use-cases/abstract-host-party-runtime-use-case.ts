import type { PartyStageId, PartyStatus } from '@pleey/domain/party';
import { HostPartyControlForbiddenError, PartyNotFoundError } from '../../../domain/errors/index.js';
import { HostPartyLifecyclePolicy } from '../../../domain/host/services/host-party-lifecycle-policy.js';
import type { PartyRuntimeContext } from '../../../domain/shared/entities/party-runtime-context.js';
import { BroadcastPartyObservationUseCase } from '../../shared/use-cases/broadcast-party-observation-use-case.js';
import type { HostPartyControlDto } from '../dto/host-party-control.dto.js';
import {
  type HostControlledPartyRuntime,
  type HostPartyRuntimeControlPort,
} from '../ports/host-party-runtime-control.port.js';

interface HostPartyRuntimeTransition {
  readonly runtime: PartyRuntimeContext | null;
  readonly status: PartyStatus;
}

export abstract class AbstractHostPartyRuntimeUseCase {
  protected constructor(
    protected readonly hostPartyRuntimeControl: HostPartyRuntimeControlPort,
    protected readonly broadcastPartyObservationUseCase: BroadcastPartyObservationUseCase,
    protected readonly hostPartyLifecyclePolicy: HostPartyLifecyclePolicy,
  ) {}

  protected async executeTransition(
    input: HostPartyControlDto,
    resolveTransition: (
      party: HostControlledPartyRuntime,
    ) => HostPartyRuntimeTransition | Promise<HostPartyRuntimeTransition>,
    resolveResetPlayerProgress?: (
      party: HostControlledPartyRuntime,
      transition: HostPartyRuntimeTransition,
    ) => {
      readonly fromStageId: PartyStageId | null;
      readonly gameId: HostControlledPartyRuntime['gameId'];
      readonly partyId: HostControlledPartyRuntime['partyId'];
      readonly settings: HostControlledPartyRuntime['settings'];
    },
  ): Promise<void> {
    const party = await this.loadControlledParty(input);
    const transition = await resolveTransition(party);

    await this.persistTransition(
      input.partyId,
      transition.status,
      transition.runtime,
      resolveResetPlayerProgress?.(party, transition),
    );
  }

  protected toLifecycleState(party: HostControlledPartyRuntime): {
    readonly questionReadingTimeSeconds: number;
    readonly playerCount: number;
    readonly runtime: PartyRuntimeContext | null;
    readonly status: PartyStatus;
  } {
    return {
      questionReadingTimeSeconds: party.settings.questionReadingTimeSeconds,
      playerCount: party.playerCount,
      runtime: party.context,
      status: party.status,
    };
  }

  protected async loadControlledParty(input: HostPartyControlDto): Promise<HostControlledPartyRuntime> {
    const party = await this.hostPartyRuntimeControl.findPartyRuntimeByPartyId(input.partyId);

    if (!party) {
      throw new PartyNotFoundError({
        hostUserId: input.hostUserId,
        partyId: input.partyId,
      });
    }

    if (party.hostUserId !== input.hostUserId) {
      throw new HostPartyControlForbiddenError({
        actualHostUserId: party.hostUserId,
        hostUserId: input.hostUserId,
        partyId: input.partyId,
      });
    }

    return party;
  }

  protected async persistTransition(
    partyId: HostPartyControlDto['partyId'],
    status: PartyStatus,
    context: PartyRuntimeContext | null,
    resetPlayerProgress?: {
      readonly fromStageId: PartyStageId | null;
      readonly gameId: HostControlledPartyRuntime['gameId'];
      readonly partyId: HostControlledPartyRuntime['partyId'];
      readonly settings: HostControlledPartyRuntime['settings'];
    },
  ): Promise<void> {
    await this.hostPartyRuntimeControl.savePartyRuntime({
      context,
      partyId,
      ...(resetPlayerProgress ? { resetPlayerProgress } : {}),
      status,
    });
    await this.broadcastPartyObservationUseCase.execute({ partyId });
  }
}
