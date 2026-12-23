import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import type { GameId } from '@pleey/domain/game';
import { PartyStageConfigurationPort } from '../../application/types/shared/ports/party-stage-configuration.port.js';

@Injectable()
export class DrizzlePartyStageConfiguration extends PartyStageConfigurationPort {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly authored: DrizzlePlayableContentReader,
  ) {
    super();
  }
  getStageCount(gameId: GameId): Promise<number> {
    return this.authored.count(this.database, gameId);
  }
}
