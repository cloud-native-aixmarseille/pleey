import { Inject, Injectable } from '@nestjs/common';
import type { PartyId } from '@pleey/domain/party';
import { PartyNotFoundError } from '../../../domain/errors/index.js';
import { HostPartyLifecyclePolicy } from '../../../domain/host/services/host-party-lifecycle-policy.js';
import { HostPartyObservationReaderPort } from '../../host/ports/host-party-observation-reader.port.js';
import { PlayerPartyObservationReaderPort } from '../../player/ports/player-party-observation-reader.port.js';
import { PartyStageConfigurationPort } from '../../types/shared/ports/party-stage-configuration.port.js';
import type { PartyObservationSnapshot } from '../entities/party-observation-snapshot.js';
import { PartyGameTypeReaderPort } from '../ports/party-game-type-reader.port.js';

@Injectable()
export class LoadPartyObservationSnapshotUseCase {
  constructor(
    private readonly lifecyclePolicy: HostPartyLifecyclePolicy,
    private readonly stageConfiguration: PartyStageConfigurationPort,
    @Inject(HostPartyObservationReaderPort)
    private readonly hostPartyObservationReader: HostPartyObservationReaderPort,
    @Inject(PlayerPartyObservationReaderPort)
    private readonly playerPartyObservationReader: PlayerPartyObservationReaderPort,
    @Inject(PartyGameTypeReaderPort)
    private readonly partyGameTypeReader: PartyGameTypeReaderPort,
  ) {}

  async execute(input: { partyId: PartyId }): Promise<PartyObservationSnapshot> {
    const snapshot = await this.findIfPresent(input);

    if (!snapshot) {
      throw new PartyNotFoundError({ partyId: input.partyId });
    }

    return snapshot;
  }

  async findIfPresent(input: { partyId: PartyId }): Promise<PartyObservationSnapshot | null> {
    const [gameType, hostObservation, playerObservation] = await Promise.all([
      this.partyGameTypeReader.findGameTypeByPartyId(input.partyId),
      this.hostPartyObservationReader.findHostObservationByPartyId(input.partyId),
      this.playerPartyObservationReader.findPlayerObservationByPartyId(input.partyId),
    ]);

    if (!gameType || !hostObservation || !playerObservation) {
      return null;
    }

    return {
      hostPermissions: this.lifecyclePolicy.permissions({
        status: hostObservation.status,
        runtime: hostObservation.context,
        playerCount: hostObservation.players.length,
        stageCount: await this.stageConfiguration.getStageCount(hostObservation.gameId),
      }),
      gameType,
      hostObservation,
      playerObservation,
    };
  }
}
