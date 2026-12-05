import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import type { GameId } from '@pleey/domain/game';
import { PartyStageConfigurationPort } from '../../application/types/shared/ports/party-stage-configuration.port.js';
import { partyStageCount } from './party-stage-count.js';

@Injectable()
export class DrizzlePartyStageConfiguration extends PartyStageConfigurationPort {
  constructor(@InjectDrizzle() private readonly database: Database) {
    super();
  }
  getStageCount(gameId: GameId): Promise<number> {
    return partyStageCount(this.database, gameId);
  }
}
