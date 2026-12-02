import { Injectable } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';
import { GameTypeParser } from '@pleey/backend-games/api';
import type { GameId } from '@pleey/domain/game';
import { PartyStageConfigurationPort } from '../../application/types/shared/ports/party-stage-configuration.port.js';
import { GameTypePartyStageConfigurationProviderRegistry } from './shared/game-type-party-stage-configuration-provider-registry.js';

@Injectable()
export class PrismaPartyStageConfigurationAdapter extends PartyStageConfigurationPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gameTypeParser: GameTypeParser,
    private readonly stageConfigurationProviderRegistry: GameTypePartyStageConfigurationProviderRegistry,
  ) {
    super();
  }

  async getStageCount(gameId: GameId): Promise<number> {
    const game = await this.prisma.game.findFirst({
      where: {
        id: gameId,
        deletedAt: null,
      },
      select: {
        type: true,
      },
    });

    if (!game) {
      return 0;
    }

    const gameType = this.gameTypeParser.parse(game.type);

    return this.stageConfigurationProviderRegistry.resolveByGameType(gameType).getStageCount(gameId);
  }
}
