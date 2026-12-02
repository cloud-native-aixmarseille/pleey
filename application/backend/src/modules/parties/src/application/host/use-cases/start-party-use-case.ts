import { Inject, Injectable } from '@nestjs/common';
import { HostPartyLifecyclePolicy } from '../../../domain/host/services/host-party-lifecycle-policy.js';
import { BroadcastPartyObservationUseCase } from '../../shared/use-cases/broadcast-party-observation-use-case.js';
import type { HostPartyControlDto } from '../dto/host-party-control.dto.js';
import { HostPartyRuntimeControlPort } from '../ports/host-party-runtime-control.port.js';
import { HostPartyRuntimeStageReferenceResolver } from '../services/host-party-runtime-stage-reference-resolver.js';
import { AbstractHostPartyRuntimeUseCase } from './abstract-host-party-runtime-use-case.js';

@Injectable()
export class StartPartyUseCase extends AbstractHostPartyRuntimeUseCase {
  constructor(
    @Inject(HostPartyRuntimeControlPort)
    hostPartyRuntimeControl: HostPartyRuntimeControlPort,
    private readonly hostPartyRuntimeStageReferenceResolver: HostPartyRuntimeStageReferenceResolver,
    broadcastPartyObservationUseCase: BroadcastPartyObservationUseCase,
    hostPartyLifecyclePolicy: HostPartyLifecyclePolicy,
  ) {
    super(hostPartyRuntimeControl, broadcastPartyObservationUseCase, hostPartyLifecyclePolicy);
  }

  async execute(input: HostPartyControlDto): Promise<void> {
    return this.executeTransition(
      input,
      async (party) =>
        this.hostPartyLifecyclePolicy.start(
          this.toLifecycleState(party),
          await this.hostPartyRuntimeStageReferenceResolver.resolveStartStateForGame({
            gameId: party.gameId,
            partyId: party.partyId,
            settings: party.settings,
          }),
        ),
      (party) => ({
        fromStageId: null,
        gameId: party.gameId,
        partyId: party.partyId,
        settings: party.settings,
      }),
    );
  }
}
