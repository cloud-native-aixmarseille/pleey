import { Inject, Injectable } from '@nestjs/common';
import { HostPartyLifecyclePolicy } from '../../../domain/host/services/host-party-lifecycle-policy.js';
import { BroadcastPartyObservationUseCase } from '../../shared/use-cases/broadcast-party-observation-use-case.js';
import type { HostPartyControlDto } from '../dto/host-party-control.dto.js';
import { HostPartyRuntimeControlPort } from '../ports/host-party-runtime-control.port.js';
import { AbstractHostPartyRuntimeUseCase } from './abstract-host-party-runtime-use-case.js';

@Injectable()
export class RestartStageUseCase extends AbstractHostPartyRuntimeUseCase {
  constructor(
    @Inject(HostPartyRuntimeControlPort)
    hostPartyRuntimeControl: HostPartyRuntimeControlPort,
    broadcastPartyObservationUseCase: BroadcastPartyObservationUseCase,
    hostPartyLifecyclePolicy: HostPartyLifecyclePolicy,
  ) {
    super(hostPartyRuntimeControl, broadcastPartyObservationUseCase, hostPartyLifecyclePolicy);
  }

  execute(input: HostPartyControlDto): Promise<void> {
    return this.executeTransition(
      input,
      (party) => this.hostPartyLifecyclePolicy.restartStage(this.toLifecycleState(party)),
      (party, transition) => ({
        fromStageId: transition.runtime?.lifecycle.stageId ?? null,
        gameId: party.gameId,
        partyId: party.partyId,
        settings: party.settings,
      }),
    );
  }
}
